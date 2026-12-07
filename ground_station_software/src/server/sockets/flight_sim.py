"""Simulated rocket flight for the mock GPS source 

!!! ONLY USED FOR THE MOCK SOURCE TO TEST DASHBOARD !!!
"""

import math
import random
from bisect import bisect_right
from dataclasses import dataclass
from functools import cache

# --- launch site -----------------------------------------------------------
# Spaceport America (IREC) area. [confirm launch site coordinates]
PAD_LAT = 32.9904
PAD_LON = -106.9750
PAD_ALT_M = 1401.0  # metres above mean sea level

# --- vehicle [confirm with team] -----------------------------------------------
DRY_MASS_KG = 36.0
PROP_MASS_KG = 12.0
BURN_S = 7.0
THRUST_N = 5000.0  # average, flat curve: 35 kN*s total impulse (N class), ~10 g off the rail
DIAMETER_M = 0.157  # 6 in airframe
RAIL_LENGTH_M = 5.2  # 17 ft
RAIL_TILT_DEG = 2.0  # from vertical
RAIL_AZIMUTH_DEG = 250.0  # direction the rail leans toward, clockwise from north (into the wind)
# Gives roughly 32k ft AGL apogee at about Mach 1.9, ~6 min liftoff to landing.

# --- recovery [confirm with team] ------------------------------------------------
DROGUE_DELAY_S = 1.0  # after apogee
DROGUE_DESCENT_MPS = 30.0  # near the ground; faster in thin air aloft
MAIN_DEPLOY_AGL_M = 457.0  # 1500 ft
MAIN_DESCENT_MPS = 7.0

# --- environment ---------------------------------------------------------------
WIND_REF_MPS = 3.0  # at 10 m AGL
WIND_SHEAR_EXP = 0.14  # power law: wind grows with height
WIND_TOWARD_DEG = 70.0  # direction the wind blows toward (from the WSW)
GROUND_TEMP_C = 25.0
LAPSE_K_PER_M = 0.0065

# --- simulation ------------------------------------------------------------------
G = 9.80665
DT_S = 0.01  # integration step
SAMPLE_S = 0.05  # stored sample spacing; at() interpolates between samples

# --- GPS model ---------------------------------------------------------------------
GPS_SIGMA_H_M = 1.5  # horizontal noise, 1 sigma
GPS_SIGMA_V_M = 3.0  # vertical noise, 1 sigma
TEMP_SIGMA_C = 0.2

# Most receivers lose lock under boost (high g; COCOM limits near 515 m/s). Off by
# default so the boost is visible; turn on to exercise the dashboard's gap handling.
BOOST_DROPOUT = False
DROPOUT_AFTER_LIFTOFF_S = 1.0
REACQUIRE_AFTER_BURNOUT_S = 4.0

# Phase lengths around the flight when the mock repeats it.
PAD_HOLD_S = 20.0  # sitting on the rail with a fix before liftoff
LANDED_HOLD_S = 30.0  # on the ground after landing
ACQUIRE_S = 5.0  # "power cycle" between repeats: no fix, so the dashboard breaks the path


@dataclass(frozen=True)
class State:
    t: float  # seconds since liftoff
    e: float
    n: float
    u: float  # metres above the pad
    ve: float
    vn: float
    vu: float
    phase: str  # 'pad' | 'boost' | 'coast' | 'drogue' | 'main' | 'landed'

    @property
    def speed(self) -> float:
        return math.sqrt(self.ve * self.ve + self.vn * self.vn + self.vu * self.vu)


def air_temp_k(u: float) -> float:
    return GROUND_TEMP_C + 273.15 - LAPSE_K_PER_M * max(u, 0.0)


def air_density(u: float) -> float:
    """ISA troposphere density at height u above the pad."""
    t_msl = 288.15 - LAPSE_K_PER_M * (PAD_ALT_M + max(u, 0.0))
    return 1.225 * (t_msl / 288.15) ** 4.2559


def speed_of_sound(u: float) -> float:
    return math.sqrt(1.4 * 287.05 * air_temp_k(u))


def body_cd(mach: float) -> float:
    """Rough drag coefficient vs Mach: flat subsonic, transonic rise, supersonic decay."""
    points = [(0.0, 0.45), (0.8, 0.47), (1.05, 0.75), (1.3, 0.68), (2.0, 0.55), (5.0, 0.5)]
    for (m0, c0), (m1, c1) in zip(points, points[1:]):
        if mach <= m1:
            return c0 + (c1 - c0) * (mach - m0) / (m1 - m0)
    return points[-1][1]


def wind(u: float) -> tuple[float, float]:
    """(east, north) wind velocity at height u."""
    speed = WIND_REF_MPS * (max(u, 2.0) / 10.0) ** WIND_SHEAR_EXP
    a = math.radians(WIND_TOWARD_DEG)
    return speed * math.sin(a), speed * math.cos(a)


def chute_cda(descent_mps: float) -> float:
    """Parachute drag area (Cd * A) for a terminal descent rate at pad-level density."""
    return 2 * DRY_MASS_KG * G / (air_density(0.0) * descent_mps**2)


def simulate() -> list[State]:
    """Integrate liftoff (t = 0) to landing; samples every SAMPLE_S, last one landed."""
    area = math.pi * (DIAMETER_M / 2) ** 2
    drogue_cda = chute_cda(DROGUE_DESCENT_MPS)
    main_cda = chute_cda(MAIN_DESCENT_MPS)
    tilt = math.radians(RAIL_TILT_DEG)
    az = math.radians(RAIL_AZIMUTH_DEG)
    rail = (math.sin(tilt) * math.sin(az), math.sin(tilt) * math.cos(az), math.cos(tilt))

    t = 0.0
    e = n = u = 0.0
    ve = vn = vu = 0.0
    phase = "boost"
    apogee_t: float | None = None
    samples: list[State] = []
    steps_per_sample = round(SAMPLE_S / DT_S)
    step = 0

    while True:
        if step % steps_per_sample == 0:
            samples.append(State(t, e, n, u, ve, vn, vu, phase))
        if phase == "landed":
            break

        burning = t < BURN_S
        mass = DRY_MASS_KG + PROP_MASS_KG * max(0.0, 1 - t / BURN_S)
        we, wn = wind(u)
        ae, an, au = ve - we, vn - wn, vu  # air-relative velocity
        air = math.sqrt(ae * ae + an * an + au * au)
        on_rail = math.sqrt(e * e + n * n + u * u) < RAIL_LENGTH_M and phase == "boost"

        # Body axis: the rail, then the air-relative velocity (weathercocking).
        if on_rail or air < 1e-6:
            axis = rail
        else:
            axis = (ae / air, an / air, au / air)

        rho = air_density(u)
        cda = body_cd(air / speed_of_sound(u)) * area
        if phase == "drogue":
            cda += drogue_cda
        elif phase == "main":
            cda += main_cda
        drag = 0.5 * rho * cda * air * air

        thrust = THRUST_N if burning else 0.0
        fe = thrust * axis[0] - (drag * ae / air if air > 0 else 0.0)
        fn = thrust * axis[1] - (drag * an / air if air > 0 else 0.0)
        fu = thrust * axis[2] - (drag * au / air if air > 0 else 0.0) - mass * G

        if on_rail:
            # Constrained to the rail: only the component along it, and no sliding back.
            along = max(0.0, fe * rail[0] + fn * rail[1] + fu * rail[2])
            fe, fn, fu = along * rail[0], along * rail[1], along * rail[2]

        ve += fe / mass * DT_S
        vn += fn / mass * DT_S
        vu += fu / mass * DT_S
        e += ve * DT_S
        n += vn * DT_S
        u += vu * DT_S
        t += DT_S
        step += 1

        if phase == "boost" and not burning:
            phase = "coast"
        if phase == "coast" and vu <= 0 and apogee_t is None:
            apogee_t = t
        if phase == "coast" and apogee_t is not None and t - apogee_t >= DROGUE_DELAY_S:
            phase = "drogue"
        if phase == "drogue" and u <= MAIN_DEPLOY_AGL_M:
            phase = "main"
        if phase in ("drogue", "main") and u <= 0:
            u = 0.0
            ve = vn = vu = 0.0
            phase = "landed"
            samples.append(State(t, e, n, u, ve, vn, vu, phase))
            break
        if t > 3600:  # safety net: never reached with sane parameters
            raise RuntimeError("flight simulation did not land within an hour")

    return samples


def _lerp(a: float, b: float, f: float) -> float:
    return a + (b - a) * f


class Flight:
    """Simulated flight sampled by time since liftoff (negative = still on the pad)."""

    def __init__(self, samples: list[State] | None = None):
        self.samples = samples if samples is not None else simulate()
        self._times = [s.t for s in self.samples]
        self.duration = self.samples[-1].t
        self.apogee = max(self.samples, key=lambda s: s.u)

    def at(self, t: float) -> State:
        last = self.samples[-1]
        if t <= 0:
            return State(t, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, "pad")
        if t >= self.duration:
            return State(t, last.e, last.n, last.u, 0.0, 0.0, 0.0, "landed")
        i = bisect_right(self._times, t) - 1
        a, b = self.samples[i], self.samples[min(i + 1, len(self.samples) - 1)]
        f = 0.0 if b.t == a.t else (t - a.t) / (b.t - a.t)
        return State(
            t,
            _lerp(a.e, b.e, f),
            _lerp(a.n, b.n, f),
            _lerp(a.u, b.u, f),
            _lerp(a.ve, b.ve, f),
            _lerp(a.vn, b.vn, f),
            _lerp(a.vu, b.vu, f),
            a.phase,
        )


def enu_to_geodetic(e: float, n: float, u: float) -> tuple[float, float, float]:
    """Small-offset ENU -> (lat, lon, alt MSL) using the WGS-84 radii at the pad."""
    a = 6378137.0
    e2 = 6.69437999014e-3
    phi = math.radians(PAD_LAT)
    s2 = math.sin(phi) ** 2
    meridian = a * (1 - e2) / (1 - e2 * s2) ** 1.5
    prime = a / math.sqrt(1 - e2 * s2)
    lat = PAD_LAT + math.degrees(n / (meridian + PAD_ALT_M))
    lon = PAD_LON + math.degrees(e / ((prime + PAD_ALT_M) * math.cos(phi)))
    return lat, lon, PAD_ALT_M + u


@cache
def default_flight() -> Flight:
    """The flight from the module constants, simulated once per process."""
    return Flight()


class FlightCycle:
    """Repeats acquire -> pad hold -> flight -> landed hold, and turns it into GPS readings."""

    def __init__(self, flight: Flight | None = None, rng: random.Random | None = None):
        self.flight = flight or default_flight()
        self.rng = rng or random.Random()
        self.period = ACQUIRE_S + PAD_HOLD_S + self.flight.duration + LANDED_HOLD_S

    def state(self, elapsed: float) -> State | None:
        """Flight state at `elapsed` seconds since the mock started, or None while acquiring."""
        c = elapsed % self.period
        if c < ACQUIRE_S:
            return None
        s = self.flight.at(c - ACQUIRE_S - PAD_HOLD_S)
        if BOOST_DROPOUT and DROPOUT_AFTER_LIFTOFF_S <= s.t <= BURN_S + REACQUIRE_AFTER_BURNOUT_S:
            return None
        return s

    def gps(self, elapsed: float) -> dict[str, float]:
        """latitude/longitude/altitude/velocity/temp; (0, 0, 0) lat/lon/alt with no fix."""
        s = self.state(elapsed)
        if s is None:
            return {"latitude": 0.0, "longitude": 0.0, "altitude": 0.0, "velocity": 0.0, "temp": self._temp(0.0)}
        g = self.rng.gauss
        lat, lon, alt = enu_to_geodetic(
            s.e + g(0, GPS_SIGMA_H_M), s.n + g(0, GPS_SIGMA_H_M), s.u + g(0, GPS_SIGMA_V_M)
        )
        return {
            "latitude": lat,
            "longitude": lon,
            "altitude": alt,
            "velocity": s.speed,  # [confirm: speed magnitude vs vertical rate with Christian]
            "temp": self._temp(s.u),
        }

    def _temp(self, u: float) -> float:
        return air_temp_k(u) - 273.15 + self.rng.gauss(0, TEMP_SIGMA_C)

"""Data Packager: tags each structured packet with its display slot and builds the JSON message.

Each packet from the board with a peripheral_id. This file:
 - maps peripheral_id to a display slot (res,user1,user2)
 - adds a server-wide sequence number and a monotonic timestamp
 - wraps everything in a JSON message to send to browser
"""

import logging
import time
from collections.abc import Callable

from ground_station_software.src.server.sockets.structured import StructuredPacket

logger = logging.getLogger("uvicorn.error")


class DataPackager:
    """
    convert each StructredPacket into a JSON telemetry message.

    drop packets with unknown peripheral_id and count drops.
    """


    """
    Initialize the packager with the peripheral_id -> slot mapping and a clock function (default: time.monotonic).
    """
    def __init__(self, slot_map: dict[int, str], clock: Callable[[], float] = time.monotonic):
        self._slot_map = dict(slot_map)
        self._clock = clock
        self._t0 = clock()
        self.seq = 0
        self.unknown = 0  # packets dropped because their peripheral has no slot
        self._warned: set[int] = set()

    """
    convert one packet to JSON telemetry message, or none if unmapped.
    """
    def package(self, pkt: StructuredPacket) -> dict | None:
        slot = self._slot_map.get(pkt.peripheral_id)
        if slot is None:
            self.unknown += 1
            if pkt.peripheral_id not in self._warned:
                self._warned.add(pkt.peripheral_id)
                logger.warning("packager: no slot for peripheral %s; dropping its packets", pkt.peripheral_id)
            return None

        msg = {
            "type": "telemetry",  
            "seq": self.seq,  
            "t_ms": int((self._clock() - self._t0) * 1000),  
            "slot": slot,
            "peripheral_id": pkt.peripheral_id,  
            "src_seq": pkt.src_seq,  
            "data": dict(pkt.fields),
        }
        self.seq += 1
        return msg

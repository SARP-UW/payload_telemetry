import type { Layout } from 'plotly.js-dist-min'
import { memo, useEffect, useRef } from 'react'
import type { Slot, TelemetryMessage } from '../contract'
import { humanize } from '../format'
import type { ReadResult } from '../hooks/streamLogic'
import { HISTORY_MAX_MESSAGES } from '../hooks/useWebSocket'
import { MAX_WINDOW_S } from '../workspace/modules'
import { hostPlot, readTheme, type ChartTheme } from './chartHost'
import { isNoFixSample, PAD_FRAC, toXY, trimTrace, visibleYRange, type ChartPoint } from './chartLogic'
import type { PlotlyApi } from './plotly'

const DEFAULT_WINDOW_SECONDS = 30 // [confirm display window]

// Each trace keeps MAX_WINDOW_S of data (any window can be picked without
// losing its start), with this as a memory backstop; the visible window is
// set by xaxis.range.
const MAX_POINTS = HISTORY_MAX_MESSAGES

type Range = [number, number]

/**
 * The single source of every axis setting. relayout replaces whole axis
 * objects (the bundled types don't allow 'xaxis.range' paths), so newPlot and
 * every relayout build their axes here and nothing gets dropped. A null
 * yRange omits yaxis entirely, leaving that axis as it is.
 */
function axesLayout(
  theme: ChartTheme,
  compact: boolean,
  yTitle: string | null,
  xRange?: Range,
  yRange?: Range | null,
): Partial<Layout> {
  const axis = { color: theme.muted, gridcolor: theme.grid, zerolinecolor: theme.grid }
  const layout: Partial<Layout> = {
    xaxis: {
      ...axis,
      ...(!compact && { title: { text: 'Time since server start (s)' } }),
      ...(xRange && { range: xRange }),
    },
  }
  if (yRange !== null) {
    layout.yaxis = {
      ...axis,
      ...(compact && yTitle && { title: { text: humanize(yTitle) } }),
      ...(yRange && { range: yRange }),
    }
  }
  return layout
}

interface LiveChartProps {
  slot: Slot
  field: string | null // null = first field that arrives for the slot
  getMessagesSince: (cursor: number) => ReadResult<TelemetryMessage>
  windowSeconds?: number
  height?: number // fixed height in px; omit to fill the container
  compact?: boolean // no title, tight margins, field name on the y axis
}

/**
 * One live line chart for one field of one slot. Data flows from the stream's
 * ref buffer straight into Plotly on its own rAF loop; React never re-renders
 * this component on new data. Follows its container's size.
 */
function LiveChart({
  slot,
  field,
  getMessagesSince,
  windowSeconds = DEFAULT_WINDOW_SECONDS,
  height,
  compact = false,
}: LiveChartProps) {
  const divRef = useRef<HTMLDivElement>(null)
  // Read inside the rAF loop so changing the window doesn't rebuild the chart.
  const windowRef = useRef(windowSeconds)

  useEffect(() => {
    windowRef.current = windowSeconds
  }, [windowSeconds])

  useEffect(() => {
    const div = divRef.current
    if (!div) return

    const theme = readTheme()
    let rafId = 0
    let plotly: PlotlyApi | null = null
    let cursor = 0
    let lastX: number | null = null
    let appliedWindow: number | null = null // window the axes were last laid out for
    let resolved: string | null = field
    // Mirror of the plotted trace (including null break points), kept in step
    // with what extendTraces keeps, so the y range can be computed without
    // reading Plotly's internal data.
    const xs: number[] = []
    const ys: (number | null)[] = []

    function tick() {
      if (!plotly || !div) return
      const { messages, cursor: next } = getMessagesSince(cursor)
      cursor = next
      const inSlot = messages.filter((m) => m.slot === slot)

      if (resolved === null) {
        const first = inSlot.find((m) => Object.keys(m.data).length > 0)
        if (first) {
          resolved = Object.keys(first.data)[0]
          plotly.relayout(div, axesLayout(theme, compact, resolved))
        }
      }

      const name = resolved
      const points: ChartPoint[] =
        name === null
          ? []
          : inSlot.filter(
              (m) => typeof (m.data as Record<string, number>)[name] === 'number' && !isNoFixSample(m, name),
            )

      let changed = false
      if (name !== null && points.length > 0) {
        const { x, y, reset } = toXY(points, name, lastX)
        if (x.length > 0) {
          if (reset) {
            xs.length = 0
            ys.length = 0
          }
          xs.push(...x)
          ys.push(...y)
          // Last point is always a real sample (breaks are only inserted before one).
          lastX = x[x.length - 1]
          trimTrace(xs, ys, lastX - MAX_WINDOW_S, MAX_POINTS)
          if (reset) {
            plotly.restyle(div, { x: [xs.slice()], y: [ys.slice()] }, [0])
          } else {
            // maxPoints = the mirror's length, so Plotly drops exactly what trimTrace did.
            plotly.extendTraces(div, { x: [x], y: [y] }, [0], xs.length)
          }
          changed = true
        }
      }

      // Re-lay out on new data, and on a window change even with no new data
      // (a stalled stream should still respond to the window picker).
      if (name !== null && lastX !== null && (changed || windowRef.current !== appliedWindow)) {
        appliedWindow = windowRef.current
        const xRange: Range = [lastX - appliedWindow, lastX]
        const yRange = visibleYRange(xs, ys, xRange[0], xRange[1], PAD_FRAC)
        plotly.relayout(div, axesLayout(theme, compact, name, xRange, yRange))
      }

      rafId = requestAnimationFrame(tick)
    }

    const dispose = hostPlot(
      div,
      (P) =>
        P.newPlot(
          div,
          [{ x: [], y: [], mode: 'lines', type: 'scatter', line: { color: theme.line, width: compact ? 1.5 : 2 } }],
          {
            ...(!compact && {
              title: {
                text: humanize(field ?? 'auto'),
                x: 0.02,
                xanchor: 'left',
                font: { size: 14, color: theme.muted },
              },
            }),
            ...(height ? { height } : { autosize: true }),
            margin: compact ? { t: 6, r: 8, b: 22, l: 46 } : { t: 36, r: 16, b: 44, l: 56 },
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor: 'rgba(0,0,0,0)',
            font: { color: theme.muted, size: compact ? 10 : 11 },
            showlegend: false,
            ...axesLayout(theme, compact, resolved),
          },
          { displayModeBar: false },
        ),
      (P) => {
        plotly = P
        rafId = requestAnimationFrame(tick)
      },
    )

    return () => {
      plotly = null // stops a tick already queued
      cancelAnimationFrame(rafId)
      dispose()
    }
  }, [slot, field, getMessagesSince, height, compact])

  return (
    <div
      ref={divRef}
      className={height ? 'chart' : 'chart chart-fill'}
      role="img"
      aria-label={`Live chart of ${humanize(field ?? 'auto')} (${slot})`}
    />
  )
}

export default memo(LiveChart)

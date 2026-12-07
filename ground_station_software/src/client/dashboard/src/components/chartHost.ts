// Plotly plumbing for LiveChart: theme colours and the load / draw / resize /
// purge lifecycle of one plot in one div.

import { loadPlotly, type PlotlyApi } from './plotly'

export interface ChartTheme {
  text: string
  muted: string
  grid: string
  line: string
}

/**
 * Chart colours from the page's CSS variables, read once when a chart is
 * created. Without a stylesheet the charts fall back to black and grey.
 */
export function readTheme(): ChartTheme {
  const css = getComputedStyle(document.documentElement)
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback
  return {
    text: v('--text', '#000000'),
    muted: v('--muted', '#666666'),
    grid: v('--border', '#d9d9d9'),
    line: v('--accent', '#000000'),
  }
}

/**
 * Host one Plotly plot in `div`: load Plotly, run `create` (which draws the
 * plot), then hand Plotly to `onReady`. Follows the div's size (Plotly only
 * tracks window resizes; modules resize on their own). Returns a disposer
 * that stops everything and purges the plot; after it runs, `onReady` is
 * never called.
 */
export function hostPlot(
  div: HTMLDivElement,
  create: (P: PlotlyApi) => Promise<unknown>,
  onReady: (P: PlotlyApi) => void,
): () => void {
  let disposed = false
  let plotly: PlotlyApi | null = null
  let resizeRaf = 0

  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(resizeRaf)
    resizeRaf = requestAnimationFrame(() => {
      if (plotly && !disposed) plotly.Plots.resize(div)
    })
  })
  observer.observe(div)

  loadPlotly().then(async (P) => {
    if (disposed) return
    await create(P)
    if (disposed) {
      P.purge(div)
      return
    }
    plotly = P
    onReady(P)
  })

  return () => {
    disposed = true
    observer.disconnect()
    cancelAnimationFrame(resizeRaf)
    if (plotly) plotly.purge(div)
  }
}

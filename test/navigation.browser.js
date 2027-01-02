// Evaluate in MarkView Browser on Alpha / Settings / Costs after the stand smoke.
// Run at phone width in both themes. The sum repository must have a numeric total.
(() => {
  const title = document.querySelector('#breadcrumbs li:nth-child(2) a')
  const views = document.querySelector('#views')
  const stage = document.querySelector('#stage')
  const table = stage.querySelector('.ws-card table')
  const lines = cell => {
    const range = document.createRange()
    range.selectNodeContents(cell)
    return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size
  }
  const total = table.querySelector('.total td:nth-child(4)')
  const split = [...table.querySelectorAll('th')].filter(cell => /^\w+$/.test(cell.textContent) && lines(cell) > 1)
  const checks = {
    phone: innerWidth <= 430 && innerWidth >= 360,
    pageFits: document.documentElement.scrollWidth === document.documentElement.clientWidth,
    project: title.innerText === 'Alpha' && title.clientWidth >= title.scrollWidth,
    views: views.clientWidth >= views.scrollWidth,
    headings: split.length === 0,
    tokens: /^\d{3,}$/.test(total.innerText) && lines(total) === 1,
    active: !!stage.querySelector('[data-focus=section-costs][aria-selected=true]')
  }
  return { ok: Object.values(checks).every(Boolean), checks, width: innerWidth, theme: document.documentElement.dataset.theme,
    split: split.map(cell => cell.textContent), total: total.innerText, lines: lines(total) }
})()

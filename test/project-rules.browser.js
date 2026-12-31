// Evaluate in MarkView Browser at phone width. Open Computers settings and the inbox
// with an outstanding project approval. Include the space used by a vertical scrollbar.
(() => {
  const w = document.querySelector('iframe#phone')?.contentWindow ?? window
  const d = w.document
  const width = d.documentElement.clientWidth
  const inside = selector => {
    const n = d.querySelector(selector)
    if (!n?.offsetWidth) return false
    const rect = n.getBoundingClientRect()
    return rect.x >= 0 && rect.right <= width && n.scrollWidth <= n.clientWidth
  }
  const controls = [...d.querySelectorAll('.bar-top button, .rule-panel button, .rule-panel select, #inbox .approval button')]
  const checks = {
    phone: w.innerWidth >= 360 && w.innerWidth <= 430,
    fits: d.documentElement.scrollWidth === width && inside('#computers'),
    settings: inside('.rule-panel') && inside('.rule-list'),
    scope: inside('#inbox .always-project') && inside('#inbox .always-computer'),
    inbox: inside('#inbox'),
    notifications: inside('#toasts'),
    targets: controls.length > 0 && controls.every(n => n.offsetWidth >= 40 && n.offsetHeight >= 40)
  }
  return { checks, ok: Object.values(checks).every(Boolean), width, viewport: w.innerWidth,
    left: d.querySelector('#inbox').getBoundingClientRect().x, theme: d.documentElement.dataset.theme }
})()

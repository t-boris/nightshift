// The window around the settings: the same look as the site, and one section shown at a time.
import { setupAppearance } from './shared/appearance.js'

const buttons = document.querySelectorAll('[data-show]')
for (const button of buttons) {
  button.addEventListener('click', () => {
    for (const other of buttons) other.setAttribute('aria-current', other === button ? 'page' : 'false')
    for (const page of document.querySelectorAll('[data-page]')) page.hidden = page.dataset.page !== button.dataset.show
    const main = document.querySelector('main')
    if (main) main.scrollTop = 0
    document.dispatchEvent(new CustomEvent('nightshift:page', { detail: { page: button.dataset.show } }))
  })
}
setupAppearance()

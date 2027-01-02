// The layout of the site in one place: where things are, what they are called, and the head every page starts with.
// A place has one name. The navigation, the breadcrumb and the title of the page all read it from here.

/** The account-wide places of the top bar, and the pages that are opened from elsewhere. */
export const PLACES = {
  projects: { title: 'Projects', lead: 'Open a project to work inside it.' },
  computers: { title: 'Computers' },
  work: { title: 'Tasks', lead: 'One agent working on one repository.' },
  items: { title: 'Work items', lead: 'What to build or fix, and what must be true when it is done.' },
  discovery: { title: 'Discovery', lead: 'Calls and notes that belong to no project yet.' },
  flows: { title: 'Workflows', lead: 'Templates. A project copies one and runs it on its work items.' },
  usage: { title: 'AI usage', lead: 'What the agents used, in every project.' },
  spending: { title: 'Limits and costs', lead: 'Limits, prices, subscriptions and expenses of the account.' },
  account: { title: 'Profile', lead: 'You, your sign-in, GitHub and your roles.' },
  inbox: { title: 'Waiting for you' }
}

/** The sections of a project, in the groups its list shows: what to do, doing it, looking at the result. */
export const GROUPS = [
  { name: '', sections: [
    { id: 'overview', icon: 'house', title: 'Overview', lead: 'What is ready, what is going on and what waits for you.' }] },
  { name: 'Plan', sections: [
    { id: 'items', icon: 'clipboard-list', title: 'Work items', lead: PLACES.items.lead },
    { id: 'discovery', icon: 'calendar-days', title: 'Calls', lead: 'Calls and notes of this project, and what was found in them.' },
    { id: 'discussions', icon: 'messages-square', title: 'Discussions', lead: 'Threads of the team, on the project or on one work item.' }] },
  { name: 'Work', sections: [
    { id: 'cockpit', icon: 'play', title: 'Cockpit', lead: 'Launch ready work items one after another.' },
    { id: 'tasks', icon: 'list-checks', title: 'Tasks', lead: PLACES.work.lead },
    { id: 'agents', icon: 'bot', title: 'Agents', lead: 'The project manager and the agents that work here now.' },
    { id: 'flows', icon: 'workflow', title: 'Workflows', lead: 'The steps a work item goes through, and their runs.' }] },
  { name: 'Code and checks', sections: [
    { id: 'files', icon: 'file-text', title: 'Files & Preview', lead: 'Files of a commit, prototypes and screen comparisons.' },
    { id: 'xray', icon: 'compass', title: 'X-Ray', lead: 'A map of the code and what a change touches.' },
    { id: 'qa', icon: 'circle-check', title: 'E2E QA', lead: 'Scenarios that check the running product.' },
    { id: 'deployments', icon: 'activity', title: 'Deployments', lead: 'Where the project runs and which revision is served.' }] },
  { name: 'Project', sections: [
    { id: 'usage', icon: 'chart-column', title: 'AI usage', lead: 'What the agents used in this project.' },
    { id: 'settings', icon: 'sliders-horizontal', title: 'Settings', lead: 'People, repositories, computers, roles and limits.' }] }
]

const SECTIONS = new Map(GROUPS.flatMap(group => group.sections).map(section => [section.id, section]))
export const sectionOf = id => SECTIONS.get(id)

/** The head of a page: its title, one line on what it is for, its actions on the right, and its tabs below. */
export function pageHead ({ el }, { title, lead, badge, actions = [], tabs }) {
  return el('div', { class: 'page-head' },
    el('div', { class: 'page-title' },
      el('h1', {}, title, badge),
      lead && el('p', {}, lead)),
    el('div', { class: 'page-actions' }, actions),
    tabs)
}

/** The same head over the list of a screen that has one. */
export function listHead ({ el }, { title, lead, actions = [] }) {
  return el('div', { class: 'list-head' },
    el('div', { class: 'page-title' }, el('h1', {}, title), el('p', {}, lead)),
    el('div', { class: 'page-actions' }, actions))
}

/** What the agents used and what limits them are two pages of one place. */
export function moneyTabs ({ el }, current) {
  return el('nav', { class: 'page-tabs', 'aria-label': 'AI usage and costs' }, ['usage', 'spending'].map(view =>
    el('a', { href: `#/${view}`, 'aria-current': view === current ? 'page' : null }, PLACES[view].title)))
}

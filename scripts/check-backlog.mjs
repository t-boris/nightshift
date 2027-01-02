// Read-only checks of the MarkView export, gallery and links. Run from the repo root.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { strict as assert } from 'node:assert'

const read = name => readFileSync(name, 'utf8')
const docs = ['README.md', ...['backlog','deployment','executor-protocol','executor-protocol.ru'].map(n=>'docs/'+n+'.md')]
const gallery = read('docs/gallery.html')
const entries = JSON.parse(gallery.match(/<script type="application\/json" id="data">(.+?)<\/script>/s)[1])
const expected = (path,pattern)=>new Set([...read(path).matchAll(pattern)].map(m=>m[1]))
const requirements = expected('docs/requirements.md',/^\| NS-(\d+[A-Z]) \|/gm)
const exercises = expected('docs/architecture/validation.md',/^\| V(\d+) \|/gm)
const active = new Map()
const stats = {features:entries.length, priorities:{}, previews:0, requirements:0, criteria:0, decisions:0, sources:0, links:0}
const coverage = new Set(), cases = new Set()
const features = readdirSync('docs/features').filter(n=>/^f\d+-/.test(n)).sort()
assert.deepEqual(entries.map(e=>e.slug).sort(),features)
const plans = ['critical','high','medium']
const ranks = [0,0,0]
const roadmap = read('docs/backlog.md')
let lastRow = -1
let lastLevel = 0
let lastP2 = 0
for(const f of entries) {
  const root = 'docs/features/'+f.slug
  const file = root+'/overview.md', spec=read(file)
  docs.push(file)
  assert(!active.has(f.n))
  assert(spec.includes('priority: '+f.priority+'\n'),file)
  assert(f.level in plans && Number(f.level)>=lastLevel, f.rank)
  lastLevel=Number(f.level)
  // P0 and P1 carry one priority each. The remaining cards form the waves P2, P3 and P4, ordered together with the cards added later (F79 and up),
  // so its ranks only rise, and its priority follows the stage.
  if(f.level==='2'){
    assert(['critical','high','medium','low'].includes(f.priority),file)
    const [,wave,number]=f.rank.match(/^P([234])\.(\d\d)$/)
    const rank=Number(wave)*100+Number(number)
    assert(rank>lastP2,f.rank)
    lastP2=rank
    ranks[2]++
  } else {
    assert.equal(f.priority,plans[f.level])
    assert.equal(f.rank,'P'+f.level+'.'+String(++ranks[f.level]).padStart(2,'0'))
  }
  const title = spec.match(/^title: (.+)$/m)?.[1]
  assert.equal(title?.replace(/ · Wave [1-9]\d* pilot$/, ''), `${f.rank} · F${f.n} ${f.title}`, file)
  assert(spec.includes('**Delivery**  '+f.rank+' · '),file)
  const row=roadmap.indexOf('| '+f.rank+' | [F'+f.n+' ')
  assert(row>lastRow,'Missing or misordered backlog row for '+f.rank)
  lastRow=row
  if(f.level!=='2'){
    for(const text of [f.scope,f.gate,f.later])assert(text && spec.includes(text),file)
  }
  assert.equal(f.parked, f.rs.some(id=>id.startsWith('29')))
  assert.equal(f.parked, spec.includes('Parked, outside the active plan'))
  if(f.parked)assert.equal(f.level,'2')
  assert(spec.includes('F'+f.n+' '+f.title), file)
  assert(spec.includes('ui_change: '+(f.ui?'yes':'no')+'\n'),file)
  assert(spec.includes('![') && spec.includes('```mermaid'),file)
  assert(roadmap.includes('features/'+f.slug+'/overview.md'),file)
  assert(existsSync('docs/'+f.img),file)
  stats.priorities[f.priority]=(stats.priorities[f.priority]||0)+1
  const prerequisites = spec.split('**Requires**  ')[1].split('\n')[0]
  assert.deepEqual([...prerequisites.matchAll(/\[F(\d+)\]/g)].map(m=>m[1]),f.deps)
  for(const prior of f.deps) {
    const p=active.get(prior)
    assert(p && p.level<=f.level && (!p.parked || f.parked) && prerequisites.includes('../'+p.slug+'/overview.md'),f.n+' requires '+prior)
  }
  active.set(f.n,f)
  for(const id of f.rs) {
    assert(spec.includes('NS-'+id),file)
    assert.equal(f.parked,id.startsWith('29'))
    coverage.add(id)
  }
  for(const id of f.vs) {
    assert(spec.includes('**V'+id+'**'),file)
    cases.add(id)
  }
  if(f.ui) {
    assert(spec.includes('](preview/index.html)'),file)
    const html=read(root+'/preview/index.html')
    assert(!/(src|href)="https?:/i.test(html),file)
    assert(html.includes('F'+f.n+' · '+f.title), file)
    stats.previews++
  }
  for(const [dir,field] of [['requirements','requirements'],['references','sources'],['decisions','decisions']]) {
    const folder=root+'/'+dir
    if(!existsSync(folder) && field==='decisions') continue
    const files=readdirSync(folder).filter(p=>p.endsWith('.md'))
    assert(files.length,folder)
    stats[field]+=files.length
    for(const name of files) {
      const path=folder+'/'+name
      docs.push(path)
      if(field!=='requirements')continue
      const body=read(path)
      assert(body.includes('The system shall'),path)
      const checks=body.match(/^- \[[ x]\] .+/gm)
      assert(checks?.length,path)
      stats.criteria+=checks.length
    }
  }
}
// Cards added to P2 later live in folders without an F number. Each has a rank of its own and a backlog row.
const taken = new Set(entries.map(f=>f.rank))
for(const slug of readdirSync('docs/features').filter(n=>!/^f\d+-/.test(n))){
  const file='docs/features/'+slug+'/overview.md'
  if(!existsSync(file))continue
  const added=read(file).match(/^title: (P[234]\.\d\d) · (F\d+) /m)
  if(!added)continue
  assert(!taken.has(added[1]),file+' repeats '+added[1])
  taken.add(added[1])
  assert(roadmap.includes('| '+added[1]+' | ['+added[2]+' ') && roadmap.includes('features/'+slug+'/overview.md'),file)
  assert(read(file).includes('**Delivery**  '+added[1]+' · '),file)
  docs.push(file)
  stats.added=(stats.added||0)+1
}
assert.equal(taken.size,entries.length+(stats.added||0))
assert.deepEqual(coverage,requirements)
assert.deepEqual(cases,exercises)
assert.deepEqual(ranks,[11,33,34])
assert.equal(entries.filter(f=>f.parked).length,2)
for(const path of docs) {
  const body=read(path)
  for(const [,url] of body.matchAll(/\]\(([^ )]+)\)/g)) {
    if(url.includes('://')||url.startsWith('#'))continue
    const target=resolve(dirname(path),url.split('#')[0])
    assert(existsSync(target),path+' links to missing '+url)
    stats.links++
  }
}
console.log({...stats,productRequirements:requirements.size,exercises:exercises.size})

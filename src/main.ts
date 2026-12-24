import '@fontsource-variable/geist'
import './style.css'
import { findButterfly } from './butterfly'
import { canRecord, Clip, clipTime, LENGTH } from './clip'
import { C, CELLS, DAY, Do, Engine, HORIZON, Kind, P, PEOPLE, PERSON, TILE, type Choice, type Difference } from './engine'
import { History } from './history'
import { addTry, prettyDate, record, RESCUE_START, rescueSeed, today, validDate } from './rescue'
import { uniforms } from './city'
import { Stage } from './stage'
import { Tour, tourSeen } from './tour'
import { clockOf, dayOf, describeChoice, describePerson, firstKinds, fluChain, lifeOf, nameOf, placeOf, twists } from './story'

const $ = <E extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as E
const ENGINE = new URL('world.wasm', document.baseURI).href
const START = DAY + 250 // Tuesday, 08:20, with the city on its way to work.
const SPEEDS = [['Slow', 6], ['Normal', 24], ['Fast', 240]] as const
const TOOLS = [
  { kind: Do.delay, label: 'Hold someone up for ten minutes', hint: 'Click a person' },
  { kind: Do.stayHome, label: 'Keep someone at home for a day', hint: 'Click a person' },
  { kind: Do.bridge, label: 'Shut a bridge', hint: 'Click a bridge' },
  { kind: Do.fire, label: 'Start a fire', hint: 'Click a building' },
  { kind: Do.park, label: 'Turn an empty lot into a park', hint: 'Click a sandy lot' },
]
const PLAY = '<svg viewBox="0 0 18 18"><path d="M4 1.5v15l12-7.5z"/></svg>'
const PAUSE = '<svg viewBox="0 0 18 18"><path d="M3 2h4v14H3zM11 2h4v14h-4z"/></svg>'

async function start() {
  const testing = import.meta.env.DEV || new URLSearchParams(location.search).has('test')
  const shared = readLink()
  const engine = await Engine.open(ENGINE)
  const rescue = shared ? null : validDate(new URLSearchParams(location.search).get('rescue'))
  const history = new History(engine, shared?.seed ?? (rescue ? rescueSeed(engine, rescue) : city()))
  history.seek(0)
  const kinds = firstKinds(engine.a)
  const canvas = $<HTMLCanvasElement>('stage')
  const stage = new Stage(canvas)

  let time = START, playing = true, speed = 0, tool = 0, focus = -1, followed = -1, inChanged = false
  let diff: Difference = { displaced: 0, lives: 0, places: 0 }
  let search: AbortController | null = null
  let drawn = -1, last = performance.now(), listed = ''

  const graph = $<SVGSVGElement>('graph'), scrub = $<HTMLInputElement>('scrub'), panel = $('panel'), tip = $('tip')
  scrub.max = String(HORIZON)

  function setPlaying(on: boolean) {
    playing = on
    $('play').innerHTML = on ? PAUSE : PLAY
    $('play').setAttribute('aria-label', on ? 'Pause' : 'Play')
  }
  function setTool(kind: number) {
    tool = tool === kind ? 0 : kind
    canvas.classList.toggle('aiming', tool !== 0)
    if (tool) setPlaying(false)
    showTools()
  }
  function change(choice: Choice): boolean {
    if (!history.change(Math.floor(time), choice)) return false
    focus = choice.kind === Do.delay || choice.kind === Do.stayHome ? choice.target : -1
    tool = 0
    unfollow()
    canvas.classList.remove('aiming')
    tip.hidden = true
    time = Math.floor(time)
    drawn = -1
    if (rescue) { showRescued(); setPlaying(true); if (speed === 0) setSpeed(1); drawGraph(); return true }
    window.history.replaceState(null, '', `${location.pathname}#${[history.seed, history.fork, choice.kind, choice.target].join('-')}`)
    drawGraph()
    showResult()
    if (speed === 0) setSpeed(1)
    setPlaying(true)
    return true
  }
  function startOver() {
    search?.abort()
    time = Math.max(START, history.fork)
    history.undo()
    unfollow()
    focus = -1
    drawn = -1
    if (rescue) time = RESCUE_START
    else window.history.replaceState(null, '', `${location.pathname}?city=${history.seed}`)
    drawGraph()
    showTools()
  }

  function unfollow() {
    followed = -1
    stage.release()
  }
  function back() {
    unfollow()
    focus = history.choice && (history.choice.kind === Do.delay || history.choice.kind === Do.stayHome) ? history.choice.target : -1
    if (!history.choice) showTools()
    else if (rescue) showRescued(false)
    else showResult()
  }
  /** Follow one person, and lay their two lives side by side. */
  function follow(person: number, changed: boolean) {
    followed = focus = person
    inChanged = changed && history.split(Math.floor(time))
    tip.hidden = true
    listed = ''
    panel.innerHTML = '<h1 id="name"></h1><p id="doing"></p><div id="life"></div><div class="row" id="acts"></div>'
    panel.scrollTop = 0
    $('name').textContent = nameOf(person)
    stage.follow(person, inChanged)
    updateLife()
  }
  function updateLife() {
    const split = history.split(Math.floor(time)), { a, b } = engine
    if (!split) inChanged = false
    const one = lifeOf(a, followed), two = split ? lifeOf(b, followed) : null
    const cells = one.map(([label, value], i) => `<tr><th>${label}</th><td>${value}</td>${two ? `<td class="${two[i][1] === value ? '' : 'off'}">${two[i][1]}</td>` : ''}</tr>`).join('')
    let html = `<table class="life">${two ? '<thead><tr><th></th><th>Original</th><th>Changed</th></tr></thead>' : ''}<tbody>${cells}</tbody></table>`
    const sick = [one, two].map((life) => !!life && life[4][1] !== 'Never')
    if (two && sick[0] !== sick[1]) {
      const chain = fluChain(History.eventsUntil(sick[1] ? b : a), followed)
      const shown = chain.length > 7 ? [...chain.slice(0, 3).map(nameOf), `${chain.length - 6} more people`, ...chain.slice(-3).map(nameOf)] : chain.map(nameOf)
      html += `<h2>How the flu reached them</h2><p>${shown.join(' → ')}. That chain only happened in the ${sick[1] ? 'changed' : 'original'} city.</p>`
    }
    const doing = describePerson(inChanged ? b : a, followed)
    const acts = split
      ? `<button data-act="swap">See the ${inChanged ? 'original' : 'changed'}</button><button data-act="back">Back</button>`
      : `${history.choice ? '' : '<button data-act="hold">Hold up 10 min</button>'}<button data-act="back">Back</button>`
    if (html + doing + acts === listed) return
    listed = html + doing + acts
    $('doing').textContent = doing
    $('life').innerHTML = html
    // Leave the buttons alone unless they change, so that one is never replaced mid-click.
    if ($('acts').innerHTML !== acts) $('acts').innerHTML = acts
    $('acts').onclick = (e) => {
      const act = (e.target as HTMLElement).dataset.act
      if (act === 'back') back()
      if (act === 'swap') follow(followed, !inChanged)
      if (act === 'hold' && !change({ kind: Do.delay, target: followed, amount: 5 })) back()
    }
  }

  function showTools(message = 'This city has 420 people. Hold one of them up for ten minutes and the city splits in two: one where it happened, one where it didn’t.') {
    listed = ''
    const tools = TOOLS.map((t) => `<li><button data-kind="${t.kind}" aria-pressed="${t.kind === tool}">${t.kind === tool ? `${t.hint}…` : t.label}</button></li>`).join('')
    const wire = () => panel.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => { b.onclick = () => setTool(Number(b.dataset.kind)) })
    if (rescue) {
      const { best, tries } = record(rescue)
      panel.innerHTML = `<h1>Rescue for ${prettyDate(rescue)}</h1><p><strong>${history.ending(C.infected).original} of the ${PEOPLE} people here will catch the flu.</strong> You can change one thing. The people in green have it already.</p>
        ${tries ? `<p>Your best so far: ${best} saved, after ${tries} ${tries === 1 ? 'try' : 'tries'}.</p>` : ''}
        <ul class="tools">${tools}<li><button id="leave">Leave the rescue</button></li></ul>`
      $('leave').onclick = () => { location.href = location.pathname }
      wire()
      return
    }
    panel.innerHTML = `<h1>Parallel Worlds</h1><p id="message"></p>
      <button class="big" id="find">Find who matters most<small>Tries all ${PEOPLE} people, then shows you both futures</small></button>
      <details ${tool || opened ? 'open' : ''}><summary>Change something yourself</summary><ul class="tools">${tools}</ul></details>
      <ul class="tools plain"><li><button id="daily">Today’s rescue: stop an outbreak</button></li>
      <li><button id="another">Visit another city</button></li></ul>`
    panel.querySelector('details')!.ontoggle = (e) => { opened = (e.target as HTMLDetailsElement).open }
    $('daily').onclick = () => { location.href = `${location.pathname}?rescue=${today()}` }
    $('another').onclick = () => { location.href = `${location.pathname}?city=${1 + Math.floor(Math.random() * 99999)}` }
    $('message').textContent = message
    $('find').onclick = find
    wire()
  }

  async function find() {
    unfollow()
    const at = history.nextBusy(Math.floor(time))
    time = at
    tool = 0
    canvas.classList.remove('aiming')
    setPlaying(false)
    search = new AbortController()
    panel.innerHTML = `<h1>Trying everyone</h1><p>Living out one future for each person, with that person held up for ten minutes.</p>
      <progress max="${PEOPLE}" value="0"></progress><p id="found">No change yet.</p><div class="row"><button id="stop">Stop</button></div>`
    $('stop').onclick = () => search?.abort()
    const bar = panel.querySelector('progress')!
    try {
      const moment = history.moment(at)
      drawn = -1
      const results = await findButterfly(ENGINE, moment, Do.delay, (done) => {
        bar.value = done.length
        const best = done.reduce((x, y) => (y.lives > x.lives ? y : x))
        if (best.lives) $('found').textContent = `Biggest so far: ${nameOf(best.person)}, ${best.lives} lives changed.`
      }, search.signal)
      time = at
      const best = results[0], quiet = results.filter((r) => r.lives === 0 && r.places === 0).length
      if (best.lives === 0) showTools('Nobody’s ten minutes matter from here on. Go back to an earlier day and try again.')
      else {
        change({ kind: Do.delay, target: best.person, amount: 5 })
        note = `${quiet} of the ${PEOPLE} people could be held up here without changing anything. This one matters most.`
        showResult()
      }
    } catch (e) {
      showTools(e instanceof DOMException ? undefined : `The search failed: ${(e as Error).message}`)
    }
    search = null
  }

  let tour: Tour | null = null
  /** The tour always tells the same story, so every step is known to work. */
  function startTour() {
    if (rescue || history.seed !== CITY) { location.href = `${location.pathname}?tour`; return }
    search?.abort()
    if (history.choice) startOver()
    unfollow()
    if (tool) setTool(tool)
    time = TOUR.tick
    drawn = -1
    setSpeed(0)
    setPlaying(false)
    showTools()
    focus = TOUR.person
    stage.follow(TOUR.person, false)
    const name = nameOf(TOUR.person), first = name.split(' ')[0]
    tour = new Tour([
      { text: `This is ${name}, walking to work. Click ${first}.`, spot: () => ({ ...stage.where(TOUR.person), r: 44 }), onSpot: () => follow(TOUR.person, false), done: () => followed === TOUR.person },
      { text: `You can change one small thing. Click “Hold up 10 min” to make ${first} ten minutes late.`, target: '[data-act=hold]', done: () => history.choice !== null },
      { enter: () => setPlaying(false), text: `Now there are two cities. On the first, ${first} was on time. On the second, ${first} was late. Click “Fast” to let two weeks go by.`, target: '#speed [data-i="2"]', done: () => speed === 2 },
      { enter: () => setPlaying(true), text: 'Watch this number. Each orange line is one person whose life is now different.', target: '.count', watch: true, button: 'Skip to the end', onButton: () => { time = HORIZON }, done: () => time >= HORIZON },
      { text: () => `${diff.lives} lives changed, all because of ten minutes. Click this name to see what happened to them.`, target: '[data-person]', done: () => followed >= 0 },
      { text: 'The same person in both cities, side by side. Orange means it turned out differently.', target: '#life', button: 'Next' },
      { enter: () => { startOver(); setSpeed(0); setPlaying(true) }, text: 'Your turn. Click anyone in the street, or click this to find the person who changes the most. Drag to turn the city, and scroll or pinch to zoom.', target: '#find', button: 'Start playing', done: () => search !== null },
    ], (skipped) => {
      tour = null
      if (!skipped) return
      if (history.choice) back()
      else { unfollow(); focus = -1; showTools(); setPlaying(true) }
    })
  }
  $('help').onclick = startTour

  let clip: Clip | null = null, clipAt = 0, resume = 0
  /** Plays the split from the start with the panels hidden, and saves it as a video. */
  async function recordClip() {
    await document.fonts.ready
    resume = time
    clip = new Clip(canvas)
    clipAt = 0
    document.body.classList.add('recording')
    $('rec').hidden = false
    stage.setBare(true)
    setPlaying(false)
    clip.start()
  }
  function endClip() {
    clip = null
    document.body.classList.remove('recording')
    $('rec').hidden = true
    stage.setBare(false)
    time = resume
  }
  async function saveClip(done: Clip) {
    endClip()
    try {
      const file = await done.finish()
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file)
      link.download = file.name
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch (e) { caption = `The video could not be saved: ${(e as Error).message}`; drawn = -1 }
  }
  $('rec').onclick = () => { clip?.cancel(); endClip() }

  let par = -1
  /** The verdict on a rescue. `fresh` is false when coming back from following someone. */
  function showRescued(fresh = true) {
    listed = ''
    const { original, changed } = history.ending(C.infected), saved = original - changed
    const { best, tries } = fresh ? addTry(rescue!, saved) : record(rescue!)
    panel.innerHTML = `<h1 id="what"></h1><div class="count"><b>${Math.abs(saved)}</b> ${saved < 0 ? 'more people caught the flu' : saved === 1 ? 'person saved' : 'people saved'}</div>
      <p>${original} would have caught it. Now ${changed} do. ${saved <= 0 ? 'Every change has side effects.' : ''}</p>
      <p>Your best: ${best}, after ${tries} ${tries === 1 ? 'try' : 'tries'}.</p>
      <p id="par"></p>
      <div class="row"><button id="share">Copy result</button><button id="over">Try again</button></div>`
    $('what').textContent = describeChoice(history.choice!, kinds)
    $('over').onclick = startOver
    $('share').onclick = () => copy($('share'), 'Copy result', `Parallel Worlds rescue, ${prettyDate(rescue!)}: I saved ${best} of ${original} people from the flu by changing one thing.\n${location.origin}${location.pathname}?rescue=${rescue}`)
    showPar()
  }
  function showPar() {
    const box = document.getElementById('par')
    if (!box) return
    if (par >= 0) { box.textContent = `Keeping the right person at home on Tuesday at 08:20 saves ${par}.`; return }
    box.innerHTML = '<button class="link">What is the best person to keep at home worth?</button>'
    box.querySelector('button')!.onclick = async () => {
      box.textContent = `Trying all ${PEOPLE} people…`
      const now = Math.floor(time), base = history.ending(C.infected).original
      search = new AbortController()
      try {
        const moment = history.moment(RESCUE_START)
        const results = await findButterfly(ENGINE, moment, Do.stayHome, () => {}, search.signal)
        par = Math.max(0, base - Math.min(...results.map((r) => r.infected)))
      } catch { box.textContent = 'That search failed. Try again.' }
      search = null
      time = now
      drawn = -1
      if (par >= 0) showPar()
    }
  }
  async function copy(button: HTMLElement, label: string, text: string) {
    try { await navigator.clipboard.writeText(text); button.textContent = 'Copied' } catch { button.textContent = 'Copying was blocked' }
    setTimeout(() => { button.textContent = label }, 1600)
  }

  let note = '', caption = '', opened = false
  function showResult() {
    listed = ''
    panel.innerHTML = `<h1 id="what"></h1><p id="note"></p><div class="count"><b id="lives">0</b> <span id="lives-word"></span></div>
      <table><thead><tr><th></th><th>Original</th><th>Changed</th></tr></thead><tbody id="stats"></tbody></table>
      <div id="most"></div><ul class="twists" id="twists"></ul>
      <div class="row"><button id="copy">Copy link</button>${canRecord() ? '<button id="film">Save video</button>' : ''}<button id="over">Start over</button></div>`
    const film = document.getElementById('film')
    if (film) film.onclick = recordClip
    $('what').textContent = describeChoice(history.choice!, kinds)
    caption = note || `${dayOf(history.fork)}, ${clockOf(history.fork)}. Everything else was exactly the same.`
    note = ''
    $('note').textContent = caption
    $('over').onclick = startOver
    $('copy').onclick = () => copy($('copy'), 'Copy link', location.href)
    updateResult()
  }
  /** The people with the most differences between their two lives. */
  function mostChanged(): number[] {
    const count = (m: number) => [1, 2, 4, 8, 16].filter((bit) => m & bit).length
    return Array.from(engine.marks.keys()).filter((i) => engine.marks[i] & 31)
      .sort((x, y) => count(engine.marks[y]) - count(engine.marks[x]) || x - y).slice(0, 2)
  }
  function whatDiffers(i: number) {
    const words = [[1, 'home'], [2, 'job'], [8, 'best friend'], [16, 'health'], [4, 'favourite shop']] as const
    return `Different ${words.filter(([bit]) => engine.marks[i] & bit).map(([, w]) => w).join(', ')}`
  }
  function updateResult() {
    if (followed >= 0) return updateLife()
    if (!history.choice || search || !document.getElementById('lives')) return
    const split = history.split(Math.floor(time)), { a, b } = engine
    const other = split ? b : a
    const lives = split ? diff.lives : 0
    $('lives').textContent = String(lives)
    $('lives-word').textContent = lives === 1 ? 'life is different' : 'lives are different'
    const rows: [string, number][] = [['Caught the flu', C.infected], ['Buildings burned', C.burned], ['Best friendships', C.friends], ['Shops closed', C.shut]]
    const stats = rows.map(([label, i]) => `<tr><th>${label}</th><td>${a.clock[i]}</td><td class="${a.clock[i] !== other.clock[i] ? 'off' : ''}">${other.clock[i]}</td></tr>`).join('')
    const list = split ? twists(History.eventsUntil(a), History.eventsUntil(b), history.fork, kinds).slice(0, 1) : []
    const html = list.map((t) => `<li class="${t.changed ? 'changed' : ''}"><small>${t.changed ? 'Only in the changed city' : 'Only in the original'}, ${dayOf(t.tick)}, ${clockOf(t.tick)}</small>${t.text}</li>`).join('')
    const most = split ? mostChanged() : []
    const people = most.length ? `<h2>Follow a changed life</h2><ul class="follow">${most.map((i) => `<li><button data-person="${i}">${nameOf(i)}<br><small>${whatDiffers(i)}</small></button></li>`).join('')}</ul>` : ''
    const healed = split && lives === 0 && history.healedBy(Math.floor(time))
    const say = healed ? 'The city absorbed it. The two worlds are the same again.' : caption
    if ($('note').textContent !== say) $('note').textContent = say
    if (stats + html + people === listed) return
    listed = stats + html + people
    $('most').innerHTML = people
    $('most').onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-person]'); if (b) follow(Number(b.dataset.person), true) }
    $('stats').innerHTML = stats
    $('twists').innerHTML = html
  }

  function drawGraph() {
    const x = (t: number) => (t / HORIZON) * 1000
    let days = ''
    for (let d = 1; d < 14; d++) days += `<path d="M${x(d * DAY)} 36v4" stroke="currentColor" opacity=".35" stroke-width="1" vector-effect="non-scaling-stroke"/>`
    let area = ''
    if (history.series.length) {
      const top = Math.max(12, ...history.series.map((s) => s.diff.lives))
      const points = history.series.map((s) => `${x(s.tick).toFixed(1)} ${(36 - (s.diff.lives / top) * 34).toFixed(1)}`)
      area = `<path d="M${x(history.fork)} 36L${points.join('L')}L1000 36z" fill="#ff5a1f" opacity=".28"/><path d="M${points.join('L')}" fill="none" stroke="#ff5a1f" stroke-width="2" vector-effect="non-scaling-stroke"/>`
    }
    graph.innerHTML = `${days}<path d="M0 36H1000" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/>${area}`
  }

  const usable = (hit: { cell: number; person: number } | null): Choice | null => {
    if (!hit) return null
    if (tool === Do.delay || tool === Do.stayHome) return hit.person < 0 ? null : { kind: tool, target: hit.person, amount: 5 }
    if (hit.cell < 0) return null
    const kind = engine.a.tiles[hit.cell * TILE]
    const fits = tool === Do.bridge ? kind === Kind.bridge : tool === Do.fire ? [Kind.home, Kind.office, Kind.shop, Kind.shutShop].includes(kind as 3) : kind === Kind.lot || kind === Kind.rubble
    return fits ? { kind: tool, target: hit.cell, amount: 0 } : null
  }
  function hover(x: number, y: number) {
    const hit = stage.pick(x, y, engine.a, history.split(Math.floor(time)) ? engine.b : null)
    const aim = tool ? usable(hit) : null
    if (!hit || (tool && !aim) || (!tool && (hit.person < 0 || !outside(hit)))) { tip.hidden = true; if (tool) focus = -1; return }
    const person = tool === 0 || tool === Do.delay || tool === Do.stayHome
    tip.innerHTML = '<b></b><span></span>'
    tip.children[0].textContent = person ? nameOf(hit.person) : tool === Do.bridge ? 'Shut this bridge' : placeOf(hit.cell, engine.a.tiles[hit.cell * TILE])
    tip.children[1].textContent = person ? describePerson(hit.changed ? engine.b : engine.a, hit.person) : ''
    if (person && tool) focus = hit.person
    tip.hidden = false
    tip.style.left = `${Math.min(x + 16, innerWidth - 260)}px`
    tip.style.top = `${Math.max(8, y - 54)}px`
  }

  const outside = (hit: { person: number; changed: boolean }) => (hit.changed ? engine.b : engine.a).people[hit.person * PERSON + P.inside] === 0
  let down: { x: number; y: number } | null = null
  canvas.addEventListener('pointerdown', (e) => { getSelection()?.removeAllRanges(); down = { x: e.clientX, y: e.clientY }; tip.hidden = true })
  canvas.addEventListener('pointermove', (e) => { if (!e.buttons && !search) hover(e.clientX, e.clientY) })
  canvas.addEventListener('pointerleave', () => { tip.hidden = true })
  canvas.addEventListener('pointerup', (e) => {
    const still = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6
    down = null
    if (!still || search) return
    const hit = stage.pick(e.clientX, e.clientY, engine.a, history.split(Math.floor(time)) ? engine.b : null)
    const choice = tool ? usable(hit) : null
    if (choice) change(choice)
    else if (!tool && hit && hit.person >= 0 && outside(hit)) follow(hit.person, hit.changed)
    else if (e.pointerType !== 'mouse') hover(e.clientX, e.clientY)
  })
  $('play').onclick = () => { if (time >= HORIZON) time = Math.max(START, history.fork); setPlaying(!playing) }
  scrub.oninput = () => { time = Math.max(rescue ? RESCUE_START : 0, Number(scrub.value)) }
  $('speed').innerHTML = SPEEDS.map(([label], i) => `<button data-i="${i}" aria-pressed="${i === speed}">${label}</button>`).join('')
  function setSpeed(i: number) {
    speed = i
    $('speed').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-pressed', String(k === speed)))
  }
  $('speed').onclick = (e) => {
    const i = (e.target as HTMLElement).dataset.i
    if (i !== undefined) setSpeed(Number(i))
  }
  window.addEventListener('keydown', (e) => {
    if (clip) { if (e.key === 'Escape') $('rec').click(); return }
    if (tour) { if (e.key === 'Escape') tour.end(true); return }
    if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); $('play').click() }
    if (e.key === 'Escape') { if (tool) setTool(tool); else if (followed >= 0) back() }
  })

  function frame(now: number) {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (playing && !search) {
      time = Math.min(HORIZON, time + dt * SPEEDS[speed][1])
      if (time >= HORIZON) setPlaying(false)
    }
    if (clip) {
      clipAt += dt
      time = clipTime(clipAt, history.fork)
    }
    const tick = Math.floor(time), split = history.split(tick)
    if (tick !== drawn) {
      history.seek(tick)
      if (split) diff = engine.compare()
      drawn = tick
      scrub.value = String(tick)
      scrub.setAttribute('aria-valuetext', `${dayOf(tick)}, ${clockOf(tick)}`)
      $('clock').textContent = clockOf(tick)
      $('day').textContent = dayOf(tick)
      updateResult()
    }
    document.body.classList.toggle('night', uniforms.night.value > 0.3)
    stage.draw(engine.a, split ? engine.b : null, split ? engine.marks : null, tick, time - tick, dt, focus)
    for (const [id, view] of [['tag-a', stage.original], ['tag-b', stage.changed]] as const) {
      $(id).hidden = !split
      if (split) { const p = stage.above(view); $(id).style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, 0)` }
    }
    tour?.frame()
    if (clip) {
      clip.frame({ title: describeChoice(history.choice!, kinds), when: `${dayOf(tick)}, ${clockOf(tick)}`, count: String(diff.lives), label: diff.lives === 1 ? 'life is different' : 'lives are different' })
      if (clipAt >= LENGTH) void saveClip(clip)
    }
    requestAnimationFrame(frame)
  }

  showTools()
  drawGraph()
  setPlaying(true)
  if (shared) {
    time = shared.tick
    if (!change(shared.choice)) showTools('That link does not work in this version of the city.')
  }
  if (testing) {
    Object.assign(window, { pw: { stage, engine, history, change, get time() { return time }, set time(t: number) { time = t }, pause: () => setPlaying(false) } })
  }
  // New players get the tour, unless a link brought them to something in particular.
  const query = new URLSearchParams(location.search)
  if (query.has('tour') || (!tourSeen() && !shared && !location.search)) startTour()
  requestAnimationFrame(frame)
}

const CITY = 2
/** Ten minutes that change 278 lives. */
const TOUR = { tick: 982, person: 210 }
const city = () => Number(/^\d{1,6}$/.exec(new URLSearchParams(location.search).get('city') ?? '')?.[0] ?? CITY)

/** #seed-tick-kind-target */
function readLink() {
  const m = /^#(\d{1,6})-(\d{1,5})-([1-5])-(\d{1,4})$/.exec(location.hash)
  if (!m) return null
  const [seed, tick, kind, target] = m.slice(1).map(Number)
  if (tick >= HORIZON || target >= CELLS) return null
  return { seed, tick, choice: { kind, target, amount: 5 } }
}

start().catch((e: Error) => {
  $('panel').innerHTML = '<h1>The city could not start</h1><p></p>'
  $('panel').querySelector('p')!.textContent = `${e.message} It needs a browser with WebGL and WebAssembly.`
})

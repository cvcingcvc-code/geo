// 本页只读取公开演示 HTML 中的已校验样本。无需初始化编辑引擎或浏览器数据库。
const one = (selector) => document.querySelector(selector)
const all = (selector) => Array.from(document.querySelectorAll(selector))
const rows = all('tbody tr')
const nav = one('.result-filters')
const search = one('input[type="search"]')
const filters = all('[data-filter]')
const quick = all('[data-quick], [data-change-filter], [data-platform]')
const tabs = all('[role=tab]')
const dialog = one('dialog')
const details = JSON.parse(one('#samples').textContent)
const platformName = (i) => tabs[i].querySelector('span').textContent
const allButton = filters[0]
let choice = allButton
let visible = rows
let current
let active = 0

function filter() {
  const { filter: result, changeFilter, platform } = choice.dataset
  const query = search.value.trim().toLowerCase()
  visible = rows.filter((row) => {
    row.hidden = Boolean(
      (result && row.dataset.result !== result) ||
      (changeFilter && row.dataset.change !== changeFilter) ||
      (platform !== undefined && !row.cells[Number(platform) + 1].classList.contains('HIT')) ||
      !row.cells[0].textContent.toLowerCase().includes(query),
    )
    return !row.hidden
  })
  for (const button of [...filters, ...quick]) {
    if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(button === choice))
  }
  one('#count').textContent = visible.length + ' 条'
  one('.no-results').hidden = visible.length !== 0
  one('.selection').hidden = !(changeFilter || platform !== undefined || query)
  const scope = changeFilter
    ? '较基线' + (changeFilter === 'gained' ? '新增' : '丢失')
    : platform !== undefined
      ? platformName(platform) + '搜到'
      : ''
  one('.selection span').textContent = [scope, query && '包含「' + search.value.trim() + '」']
    .filter(Boolean)
    .join(' · ')
  one('.scroll').scrollTop = 0
}

function select(control) {
  choice = control
  filter()
}

for (const button of filters)
  button.onclick = () => {
    if (button === allButton) search.value = ''
    select(button)
  }

for (const button of quick) {
  button.disabled = false
  button.onclick = () => {
    const target = filters.find((f) => f.dataset.filter === button.dataset.quick) || button
    search.value = ''
    select(choice === target ? allButton : target)
    one('#questions').scrollIntoView({ block: 'nearest' })
  }
}
search.oninput = filter
one('.selection button').onclick = () => {
  search.value = ''
  select(allButton)
}
nav.hidden = false
one('.print').hidden = false
one('.print').onclick = () => window.print()

function present(platform) {
  active = platform
  const cells = details.entries[current.sectionRowIndex]
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(platform === i))
    tab.tabIndex = platform === i ? 0 : -1
    const td = current.cells[i + 1]
    const status = tab.querySelector('strong')
    status.textContent = td.textContent
    status.className = td.className
  })
  const data = cells[platform]
  const expired = data.expires && data.expires <= Date.now()
  const text = details.answers[data.answer]
  one('#evidence').setAttribute('aria-labelledby', tabs[platform].id)
  one('#evidence h3').textContent = platformName(platform) + ' · ' + (data.reason || '待核实')
  one('#evidence .body').textContent = expired
    ? '本次回答已到期，无法查看正文。'
    : (text ?? '尚未取得这次采样的有效回答，暂不判定为未提及。')
  const date = data.observed
    ? new Date(data.observed + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
    : ''
  const meta = one('.meta')
  meta.textContent = '基线' + data.before + ' → 本轮' + current.cells[platform + 1].textContent
  if (date) {
    const timestamp = document.createElement('span')
    timestamp.textContent = '采样时间 ' + date + '（北京时间）'
    meta.append(timestamp)
  }
  one('.dialog-foot [role=status]').textContent = ''
  one('.url').hidden = true
}

function inspect(row, index) {
  current = row
  one('.code').textContent = row.dataset.id
  one('#question').textContent = row.querySelector('.question-link span').textContent
  const status = one('.key .badge')
  status.textContent = row.querySelector('.badge').textContent
  status.className = 'badge ' + row.dataset.result
  one('.comparison').textContent = '较基线 · ' + row.querySelector('.delta').textContent
  const pos = visible.indexOf(row)
  one('.prev').disabled = pos <= 0
  one('.next').disabled = pos >= visible.length - 1
  const first = cellsIndex(row, row.dataset.result === 'PENDING' ? 'UNKNOWN' : 'HIT')
  present(index ?? (first < 0 ? 0 : first))
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function cellsIndex(row, status) {
  return tabs.findIndex((_, i) => row.cells[i + 1].classList.contains(status))
}
if (typeof dialog.showModal === 'function') {
  one('.hint').hidden = false
  for (const row of rows) row.querySelector('button').disabled = false
  one('tbody').onclick = (event) => {
    const cell = event.target.closest('td')
    if (!cell || window.getSelection()?.toString()) return
    const index = cell.cellIndex
    inspect(cell.parentElement, index > 0 && index <= tabs.length ? index - 1 : undefined)
  }
  for (const [i, tab] of tabs.entries()) {
    tab.onclick = () => present(i)
    tab.onkeydown = (e) => {
      const j = {
        ArrowLeft: (i + tabs.length - 1) % tabs.length,
        ArrowRight: (i + 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[e.key]
      if (j === undefined) return
      e.preventDefault()
      present(j)
      tabs[j].focus()
    }
  }
  one('.prev').onclick = () => inspect(visible[visible.indexOf(current) - 1], active)
  one('.next').onclick = () => inspect(visible[visible.indexOf(current) + 1], active)
  one('.close').onclick = () => dialog.close()
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close()
  }
  one('.copy').onclick = async () => {
    const url = new URL('/preview/', location.origin)
    url.searchParams.set('q', current.dataset.id)
    url.searchParams.set('p', tabs[active].id.slice(4))
    try {
      await navigator.clipboard.writeText(url.href)
      one('.dialog-foot [role=status]').textContent = '已复制'
    } catch {
      const input = one('.url')
      input.hidden = false
      input.value = url.href
      input.select()
      one('.dialog-foot [role=status]').textContent = '请手动复制'
    }
  }
  const params = new URLSearchParams(location.search)
  const row = rows.find((r) => r.dataset.id === params.get('q'))
  if (row) {
    const index = tabs.findIndex((t) => t.id === 'tab-' + params.get('p'))
    inspect(row, index >= 0 ? index : undefined)
    dialog.addEventListener(
      'close',
      () => {
        const url = new URL(location.href)
        url.searchParams.delete('q')
        url.searchParams.delete('p')
        history.replaceState(null, '', url)
        row.querySelector('button').focus()
      },
      { once: true },
    )
  }
}
filter()
;(() => {
  const sweep = () => {
    for (const el of Array.from(document.querySelectorAll('iframe, body > *'))) {
      const isIframe =
        el.tagName === 'IFRAME' &&
        ((el.getAttribute('title') || '').includes('Netlify') ||
          (el.getAttribute('src') || '').includes('netlify.com'))
      const hasShadow = Boolean(
        el.shadowRoot &&
        el.shadowRoot.querySelector('iframe[title*="Netlify"], iframe[src*="netlify.com"]'),
      )
      if (isIframe || hasShadow || el.hasAttribute('data-netlify-deploy-id')) el.remove()
    }
  }
  sweep()
  const observer = new MutationObserver(sweep)
  observer.observe(document.documentElement, { childList: true, subtree: true })
  setTimeout(() => observer.disconnect(), 15000)
})()

// 首页只筛选服务端生成的公开样例，不依赖工作台和本地数据库。
const nav = document.querySelector('nav')
const search = nav.querySelector('input')
const filters = nav.querySelectorAll('button')
const rows = document.querySelectorAll('tbody tr')
function filter() {
  const key = nav.querySelector('.active').dataset.filter
  const query = search.value.trim().toLowerCase()
  let total = 0
  for (const row of rows) {
    row.hidden =
      (key && row.dataset.result !== key) || !row.cells[0].textContent.toLowerCase().includes(query)
    if (!row.hidden) total++
  }
  document.querySelector('#count').textContent = total + ' 条'
  document.querySelector('.no-results').hidden = total !== 0
  document.querySelector('.scroll').scrollTop = 0
}
for (const button of filters)
  button.onclick = () => {
    for (const item of filters) {
      item.classList.toggle('active', item === button)
      item.setAttribute('aria-pressed', String(item === button))
    }
    filter()
  }
search.oninput = filter
nav.hidden = false
const printButton = document.querySelector('.print')
printButton.hidden = false
printButton.onclick = () => window.print()

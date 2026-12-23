const [major, minor] = process.versions.node.split('.').map(Number)
if (major !== 24 || minor < 15) {
  console.error('当前 Node.js ' + process.versions.node + '，请安装 Node.js 24.15 或更新的 24.x LTS。')
  process.exit(1)
}

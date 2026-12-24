// Exercise the packaged preload and renderer without starting a network engine or changing system settings.
const { app, BrowserWindow, ipcMain, contentTracing } = require('electron')
const path = require('node:path')
app.setPath('userData', process.env.KOALA_TEST_DIR)
const responses = {
  getAppConfig: { sysProxy: { enable: false }, appTheme: 'dark' },
  getProfileConfig: {
    current: 'test',
    items: [
      {
        id: 'test',
        name: 'Local fixture',
        type: 'local',
        announce: 'Active subscription',
        extra: { total: 0, expire: 0 },
        supportUrl: 'https://t.me/example'
      }
    ]
  },
  getControledMihomoConfig: { mode: 'rule' },
  getCoreState: { status: 'stopped' },
  getEffectivePorts: { 'mixed-port': { value: 7890 } },
  getSkippedRules: { rules: [] },
  mihomoGroups: ['💬 Discord', '📺 Youtube'].map((name) => ({
    name,
    type: 'Selector',
    now: '🛡️ VPN',
    history: [],
    all: ['🛡️ VPN', '🔓 Без VPN'].map((name) => ({ name, history: [] }))
  })),
  getVersion: require('../../package.json').version,
  mihomoVersion: { version: 'v1.19.35', meta: true },
  installedCores: ['mihomo'],
  checkCorePermission: { mihomo: false, 'mihomo-alpha': false },
  getEffectiveLogLevel: { value: 'info', fromProfile: false },
  isPortable: false,
  serviceStatus: 'not-installed',
  testServiceConnection: false,
  getAutoRun: false,
  checkElevateTask: false,
  getInterfaces: [],
  getThemes: [],
  getIcon: null,
  getRuntimeConfigStr: 'mode: rule\nlog-level: info\n',
  getCurrentProfileStr: 'mode: direct\n',
  getRawProfileStr: 'mode: direct\n',
  isProfileEdited: false,
  needsFirstRunAdmin: false,
  windowIsMaximized: false,
  mihomoProxyDelay: { delay: 62 },
  setLanguage: null,
  setNativeTheme: null,
  applyTheme: null,
  getAppName: null,
  getIconDataURL: null
}
responses.mihomoGroups.unshift({
  name: '🛡️ VPN',
  type: 'Selector',
  now: '🇸🇪 Sweden',
  history: [],
  all: [{ name: '🇸🇪 Sweden', history: [] }]
})
responses.mihomoGroups.push({
  name: '🎮 Игры',
  type: 'Selector',
  now: '🔓 Без VPN',
  history: [],
  all: ['🔓 Без VPN', '🛡️ VPN'].map((name) => ({ name, history: [] }))
})
for (const [channel, response] of Object.entries(responses)) {
  ipcMain.handle(channel, () => response)
}
let autoRun = false
ipcMain.handle('checkAutoRun', () => autoRun)
ipcMain.handle('enableAutoRun', () => {
  autoRun = true
})
ipcMain.handle('disableAutoRun', () => {
  autoRun = false
})
ipcMain.handle('patchAppConfig', (_, patch) => Object.assign(responses.getAppConfig, patch))
ipcMain.handle('prepareVpnConnection', () => {})
ipcMain.handle('patchControledMihomoConfig', (_, patch) =>
  Object.assign(responses.getControledMihomoConfig, patch)
)
ipcMain.handle('updateTrayIcon', () => {})
ipcMain.handle('checkUpdate', () => ({
  version: '1.0.1',
  changelog: 'Portable release',
  portableUrl:
    'https://github.com/Spe1eon/skales-clash/releases/download/v1.0.1/Skales-Clash-1.0.1-win-x64.zip'
}))
let zapretScanCount = 0
const zapret = {
  available: true,
  version: '2.0.0',
  state: 'idle',
  profiles: ['general.bat', 'general (ALT).bat']
}
ipcMain.handle('getZapretStatus', () => zapret)
globalThis.zapret = zapret
ipcMain.handle('installZapretUpdate', (_event, version) => {
  zapret.rollbackVersion = zapret.version
  zapret.version = version
  zapret.updateVersion = undefined
})
ipcMain.handle('rollbackZapretUpdate', () => {
  zapret.updateVersion = zapret.version
  zapret.version = zapret.rollbackVersion
  zapret.rollbackVersion = undefined
})
ipcMain.handle('selectZapretProfile', (_, profile) => {
  zapret.selected = profile
  if (zapret.state === 'running') zapret.profile = profile
})
ipcMain.handle('startZapret', (_, profile) => {
  zapret.profile = profile
  zapret.state = 'running'
})
ipcMain.handle('stopZapret', () => {
  zapret.state = 'idle'
})
ipcMain.handle('scanZapretProfiles', () => {
  zapretScanCount++
  globalThis.zapretScanCount = zapretScanCount
  zapret.savedScan = {
    completedAt: Date.now(),
    version: zapret.version,
    state: 'done',
    total: 4,
    results: [
      { profile: 'general.bat', apiMs: 180, youtubeMs: 89 },
      { profile: 'general (FAIL).bat', apiMs: null, youtubeMs: null },
      { profile: 'general (ALT2).bat', apiMs: 120, youtubeMs: null },
      { profile: 'general (ALT).bat', apiMs: 45, youtubeMs: 56 }
    ]
  }
})
ipcMain.handle('readSubscriptionClipboard', () => 'https://example.test/subscription')
let win
ipcMain.on('compact-home', (_event, compact) => {
  win.setContentSize(...(compact ? [440, 530] : [720, 600]))
})
globalThis.closedIds = []
ipcMain.handle('mihomoCloseConnection', (_, id) => {
  globalThis.closedIds.push(id)
})
ipcMain.handle('mihomoChangeProxy', (_, group, target) => {
  responses.mihomoGroups.find(({ name }) => name === group).now = target
})
ipcMain.handle('mihomoCloseAllConnections', (_, group) => {
  globalThis.closedIds.push(group || '*')
})
ipcMain.handle('setMihomoConnectionsWanted', (_, wanted) => {
  if (!wanted) return
  const connections = ['Writer', 'Reader'].map((process) => ({
    id: process,
    start: new Date().toISOString(),
    upload: 10,
    download: 20,
    chains: ['DIRECT'],
    rule: 'Match',
    metadata: { process, processPath: '/' + process, host: process + '.example', network: 'tcp' }
  }))
  win.webContents.send('mihomoConnections', {
    connections,
    downloadTotal: 40,
    uploadTotal: 20,
    memory: 0
  })
})

app.whenReady().then(async () => {
  if (process.env.KOALA_TRACE) {
    await contentTracing.startRecording({
      included_categories: ['blink.user_timing', 'devtools.timeline', 'v8', 'toplevel']
    })
  }
  win = new BrowserWindow({
    width: 1100,
    height: 760,
    webPreferences: { preload: path.resolve('out/preload/index.js'), sandbox: false }
  })
  ipcMain.handle('windowIsVisible', () => win.isVisible() && !win.isMinimized())
  win.on('hide', () => win.webContents.send('window-visibility', false))
  win.on('show', () => win.webContents.send('window-visibility', true))
  ipcMain.handle('windowClose', () => win.close())
  win.on('closed', () => app.quit())
  await win.loadFile(path.resolve('out/renderer/index.html'))
})

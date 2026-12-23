import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { t } from '../utils/i18n'

const run = promisify(execFile)

// The portable EXE already requests administrator rights. A Run entry cannot launch it.
// Pass paths as data so spaces, apostrophes and non-ASCII folder names survive unchanged.
const scheduler = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$name = $env:SKALES_TASK_NAME
$exe = $env:SKALES_TASK_EXE
$user = [Security.Principal.WindowsIdentity]::GetCurrent()
$sid = $user.User.Value
$service = New-Object -ComObject 'Schedule.Service'
$service.Connect()
$root = $service.GetFolder('\')

function Read-StartupTask {
  try { return $root.GetTask($name) }
  catch {
    if ($_.Exception.GetBaseException().HResult -ne -2147024894) { throw }
    return $null
  }
}

function Is-CurrentUser($id) {
  if (!$id) { return $false }
  if ($id -eq $sid -or $id -eq $user.Name) { return $true }
  try {
    return [Security.Principal.NTAccount]::new($id).Translate([Security.Principal.SecurityIdentifier]).Value -eq $sid
  } catch { return $false }
}

# Use Task Scheduler's native numeric enums, independent of CIM module versions and locale.
if ($env:SKALES_TASK_ACTION -eq 'enable') {
  $definition = $service.NewTask(0)
  $definition.RegistrationInfo.Description = 'Skales Clash - start at Windows sign-in'
  $definition.Principal.UserId = $sid
  $definition.Principal.LogonType = 3 # InteractiveToken
  $definition.Principal.RunLevel = 1 # HighestAvailable
  $settings = $definition.Settings
  $settings.DisallowStartIfOnBatteries = $false
  $settings.StopIfGoingOnBatteries = $false
  $settings.ExecutionTimeLimit = 'PT0S'
  $settings.MultipleInstances = 2 # IgnoreNew
  $settings.Enabled = $true
  $trigger = $definition.Triggers.Create(9) # Logon
  $trigger.UserId = $sid
  $trigger.Enabled = $true
  $action = $definition.Actions.Create(0) # Exec
  $action.Path = $exe
  $action.WorkingDirectory = [IO.Path]::GetDirectoryName($exe)
  $root.RegisterTaskDefinition($name, $definition, 6, $sid, $null, 3) | Out-Null
} elseif ($env:SKALES_TASK_ACTION -eq 'disable' -and (Read-StartupTask)) {
  $root.DeleteTask($name, 0)
}
$task = Read-StartupTask
if (!$task) { 'absent'; return }
$def = $task.Definition
if (!$task.Enabled) { 'invalid:disabled'; return }
if ($def.Principal.RunLevel -ne 1 -or $def.Principal.LogonType -ne 3) { 'invalid:permissions'; return }
if (!(Is-CurrentUser $def.Principal.UserId)) { 'invalid:account'; return }
if ($def.Triggers.Count -ne 1) { 'invalid:trigger'; return }
$login = $def.Triggers.Item(1)
if ($login.Type -ne 9 -or !$login.Enabled -or !(Is-CurrentUser $login.UserId)) { 'invalid:login'; return }
if ($def.Actions.Count -ne 1) { 'invalid:actions'; return }
$launch = $def.Actions.Item(1)
if ($launch.Type -ne 0 -or $launch.Path -ne $exe -or $launch.Arguments) { 'invalid:path'; return }
'enabled'
`

export async function portableStartup(
  action: 'check' | 'enable' | 'disable',
  exe: string,
  taskName = 'skales-clash'
): Promise<boolean> {
  const powershell = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  )
  const { stdout } = await run(
    powershell,
    ['-NoProfile', '-NonInteractive', '-Command', scheduler],
    {
      windowsHide: true,
      timeout: 30000,
      env: {
        ...process.env,
        SKALES_TASK_NAME: taskName,
        SKALES_TASK_EXE: exe,
        SKALES_TASK_ACTION: action
      }
    }
  ).catch((error) => {
    throw new Error(t('error.startupTask') + ' ' + (error.stderr?.trim() || error.code), {
      cause: error
    })
  })
  const state = stdout.trim().split(/\r?\n/).at(-1) ?? ''
  if (
    (action === 'enable' && state !== 'enabled') ||
    (action === 'disable' && state !== 'absent') ||
    (!['enabled', 'absent'].includes(state) && !state.startsWith('invalid:'))
  ) {
    throw new Error(
      t('error.startupTask') + ' [' + taskName + ' · ' + (state || 'no response') + ']'
    )
  }
  return state === 'enabled'
}

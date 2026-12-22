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
function Read-StartupTask {
  Get-ScheduledTask | Where-Object { $_.TaskPath -eq '\' -and $_.TaskName -eq $name }
}
if ($env:SKALES_TASK_ACTION -eq 'enable') {
  $action = New-ScheduledTaskAction -Execute $exe -WorkingDirectory ([IO.Path]::GetDirectoryName($exe))
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $user.Name
  $principal = New-ScheduledTaskPrincipal -UserId $user.Name -LogonType Interactive -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskPath '\' -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
} elseif ($env:SKALES_TASK_ACTION -eq 'disable' -and (Read-StartupTask)) {
  Unregister-ScheduledTask -TaskPath '\' -TaskName $name -Confirm:$false
}
$task = Read-StartupTask
if (!$task) { 'absent'; return }
function Is-CurrentUser($id) {
  if (!$id) { return $false }
  if ($id -eq $user.User.Value -or $id -eq $user.Name) { return $true }
  try {
    return [Security.Principal.NTAccount]::new($id).Translate([Security.Principal.SecurityIdentifier]).Value -eq $user.User.Value
  } catch { return $false }
}
$logon = $task.Triggers | Where-Object {
  $_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' -and $_.Enabled -and (Is-CurrentUser $_.UserId)
}
if ($task.Settings.Enabled -and $logon -and (Is-CurrentUser $task.Principal.UserId) -and
    $task.Principal.RunLevel -eq 'Highest' -and $task.Principal.LogonType -eq 'Interactive' -and
    $task.Actions.Count -eq 1 -and $task.Actions[0].Execute -eq $exe -and !$task.Actions[0].Arguments) {
  'enabled'
} else { 'invalid' }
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
  const state = stdout.trim()
  if (
    (action === 'enable' && state !== 'enabled') ||
    (action === 'disable' && state !== 'absent') ||
    !['enabled', 'absent', 'invalid'].includes(state)
  ) {
    throw new Error(t('error.startupTask'))
  }
  return state === 'enabled'
}

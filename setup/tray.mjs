// The icon that shows AP Desk is running: in the notification area by the clock on Windows, in the tray on a Linux
// desktop that offers one. It appears when the desk starts and goes when the desk stops (it asks check.mjs status),
// and a second one never appears.
//   node setup/tray.mjs start   shows the icon (returns at once); nothing happens when one is already there
//   node setup/tray.mjs stop    stops the desk and says so (the Linux launcher's and tray's Stop AP Desk)
//   node setup/tray.mjs watch   the Linux icon's own watcher (start runs it)
//   node setup/tray.mjs open    opens the desk in the browser (the Linux icon's click), with its one-time link when it has one
// Windows: PowerShell with System.Windows.Forms, which Windows already has, in a hidden window; no admin rights, no
// package. Its whole script is the text in TRAY_PS, passed on the command line (no script file is run). Linux: yad
// when it is installed (looked for each time; nothing is installed). macOS: no icon; setup/start.command and setup/stop.command.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { spawn, spawnSync } from 'node:child_process';
import { deskStatus, stopDesk, deskLink } from './check.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = process.env.APD_DATA || path.join(ROOT, 'data');
const SELF = fileURLToPath(import.meta.url);

// One statement per line; the lines are joined with spaces, so every statement ends with ";" or a brace. No double
// quote anywhere ($q stands for one), so the command line carries it whole.
export const TRAY_PS = [
  'Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing;',
  "$fresh = $false; $mutex = New-Object System.Threading.Mutex($true, 'Local\\APDeskTray', [ref]$fresh);",
  'if (-not $fresh) { exit 0 };',
  '$q = [char]34; $global:seen = $false; $global:bye = $null; $since = Get-Date;',
  // a program run with no window of its own; with $wait, its exit code
  '$run = { param($exe, $line, $wait) try { $i = New-Object System.Diagnostics.ProcessStartInfo; $i.FileName = $exe; $i.Arguments = $line; $i.UseShellExecute = $false; $i.CreateNoWindow = $true; $i.WorkingDirectory = $env:APD_ROOT; $p = [System.Diagnostics.Process]::Start($i); if ($wait) { $p.WaitForExit(); return $p.ExitCode } } catch { return 9 } };',
  '$tray = New-Object System.Windows.Forms.NotifyIcon;',
  'try { $tray.Icon = New-Object System.Drawing.Icon($env:APD_ICON) } catch { $tray.Icon = [System.Drawing.SystemIcons]::Application };',
  "$tray.Text = 'AP Desk is starting'; $tray.Visible = $true;",
  // open.bat by a short path from the AP Desk folder (the working folder): the folder name is never in cmd's command line
  "$open = { & $run 'cmd.exe' '/d /c call setup\\open.bat desk' $false };",
  '$quit = { $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); [System.Windows.Forms.Application]::Exit() };',
  "$menu = New-Object System.Windows.Forms.ContextMenuStrip; $openItem = $menu.Items.Add('Open AP Desk'); $stopItem = $menu.Items.Add('Stop AP Desk'); $tray.ContextMenuStrip = $menu;",
  '$openItem.add_Click({ & $open });',
  '$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { & $open } });',
  "$stopItem.add_Click({ $tray.Text = 'AP Desk is stopping'; $c = & $run $env:APD_NODE ($q + $env:APD_CHECK + $q + ' stop') $true; if ($c -eq 2) { $tray.Text = 'AP Desk did not stop'; $tray.ShowBalloonTip(10000, 'AP Desk did not stop', 'It still answers. Restart the PC, or end Node.js in Task Manager.', [System.Windows.Forms.ToolTipIcon]::Warning) } else { $tray.Text = 'AP Desk has stopped'; $tray.ShowBalloonTip(4000, 'AP Desk', 'AP Desk has stopped. Your data is kept.', [System.Windows.Forms.ToolTipIcon]::Info); $global:bye = (Get-Date).AddSeconds(5) } });",
  '$timer = New-Object System.Windows.Forms.Timer; $timer.Interval = 3000;',
  // the icon goes once the desk stops answering, or when it never answered within two minutes
  "$timer.add_Tick({ if ($global:bye) { if ((Get-Date) -gt $global:bye) { & $quit }; return }; $c = & $run $env:APD_NODE ($q + $env:APD_CHECK + $q + ' status') $true; if ($c -eq 0) { $global:seen = $true; $tray.Text = 'AP Desk is running' } elseif ($global:seen -or ((Get-Date) - $since).TotalSeconds -gt 120) { & $quit } });",
  '$timer.Start(); [System.Windows.Forms.Application]::Run(); $mutex.ReleaseMutex();',
].join(' ');

// The Windows command: the folder names travel in environment variables, never inside the script.
export function cmdTrayWin(root = ROOT, node = process.execPath) {
  return {
    cmd: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-Command', TRAY_PS], detached: true,
    env: { APD_ROOT: root, APD_NODE: node, APD_CHECK: path.join(root, 'setup', 'check.mjs'), APD_ICON: path.join(root, 'setup', 'assets', 'apdesk.ico') },
  };
}

// Is a program on PATH? Looked up each time, nothing is installed.
export const onPath = (name, env = process.env) => String(env.PATH || '').split(path.delimiter).filter(Boolean).some(d => { try { fs.accessSync(path.join(d, name), fs.constants.X_OK); return true; } catch { return false; } });

// The Linux icon: yad's notification icon, when yad is installed and there is a desktop to show it on. Its menu
// (the right button) has Open AP Desk and Stop AP Desk; a click opens the desk (tray.mjs open: with the desk's
// one-time link when it has one). Null when there is none.
export function linuxTray({ root = ROOT, has = (t) => onPath(t), env = process.env, node = process.execPath }) {
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return null;
  if (!has('yad')) return null;
  if (/[!|"\\$`]/.test(root + node)) return null;                  // the menu's own separators, or what its quoting cannot hold
  const run = (what) => `"${node}" "${path.join(root, 'setup', 'tray.mjs')}" ${what}`;
  return { cmd: 'yad', args: ['--notification', `--image=${path.join(root, 'setup', 'assets', 'apdesk.png')}`, '--text=AP Desk is running', `--command=${run('open')}`, `--menu=Open AP Desk!${run('open')}|Stop AP Desk!${run('stop')}`] };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const notify = (text) => { if (process.platform === 'linux' && onPath('notify-send')) spawnSync('notify-send', ['-a', 'AP Desk', 'AP Desk', text], { stdio: 'ignore', timeout: 5000 }); };

// Shows the icon, and returns at once.
export function startTray({ platform = process.platform, env = process.env } = {}) {
  if (platform === 'win32') {
    const c = cmdTrayWin();
    spawn(c.cmd, c.args, { cwd: ROOT, env: { ...env, ...c.env }, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return 'windows';
  }
  if (platform === 'linux' && linuxTray({ env })) {
    spawn(process.execPath, [SELF, 'watch'], { cwd: ROOT, env, detached: true, stdio: 'ignore' }).unref();
    return 'linux';
  }
  return 'none';
}

// The Linux watcher: one at a time (data/tray.pid), shows the icon once the desk answers, removes it when it stops.
async function watchLinux() {
  const pidFile = path.join(DATA, 'tray.pid');
  try { const old = Number(fs.readFileSync(pidFile, 'utf8')); if (old && old !== process.pid) { process.kill(old, 0); return 0; } } catch {}   // that one still runs
  fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(pidFile, String(process.pid));
  const bye = (code) => { try { if (Number(fs.readFileSync(pidFile, 'utf8')) === process.pid) fs.rmSync(pidFile, { force: true }); } catch {} return code; };
  let st = await deskStatus();
  for (let i = 0; i < 60 && !st.running; i++) { await sleep(2000); st = await deskStatus(); }
  if (!st.running) return bye(0);
  const c = linuxTray({}); if (!c) return bye(0);
  const icon = spawn(c.cmd, c.args, { cwd: ROOT, stdio: 'ignore' });
  let gone = false; icon.on('exit', () => { gone = true; }); icon.on('error', () => { gone = true; });
  while (!gone) {
    await sleep(3000);
    if (!(await deskStatus()).running) { icon.kill(); notify('AP Desk has stopped. Your data is kept.'); break; }
  }
  return bye(0);
}

// Stop AP Desk from the launcher or the tray: the same stop as setup/stop.sh, said in one line.
async function stopAndSay() {
  const r = await stopDesk();
  const line = r === 'stopped' ? 'AP Desk has stopped. Your data is kept.' : r === 'not running' ? 'AP Desk was not running.' : 'AP Desk did not stop. It still answers. Restart the computer to stop it.';
  console.log(line); notify(line);
  return r === 'still running' ? 2 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const cmd = process.argv[2];
  if (cmd === 'start') startTray();
  else if (cmd === 'watch') process.exit(await watchLinux());
  else if (cmd === 'stop') process.exit(await stopAndSay());
  else if (cmd === 'open') { spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [await deskLink()], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref(); }
  else { console.log('Use: node setup/tray.mjs start | stop | open'); process.exit(1); }
}

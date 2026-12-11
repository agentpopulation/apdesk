# Desktop helper for Windows: in-box PowerShell 5.1 and .NET, UI Automation to read and act, SendInput only for
# allowed keys and for typing where SetValue is not offered. Started by helper.js with a fixed bootstrap, so stdin is
# data only. One JSON line in: { id, verb, args: base64(UTF-8 JSON) }. One JSON line out: { id, b64: base64(UTF-8 JSON
# of { ok, code?, state, windows? | tree? }) }. Verbs: windows, tree, act, key, state, release, front.
# Every act and key call checks the binding (window handle + pid + exe path + process start time) against the
# foreground window right before and right after each input event, inside the same call: any mismatch is 'moved'.
# Typed text is never echoed back. No clipboard. No network. Exits on stdin EOF and when APD_HELPER_MS runs out.

$ErrorActionPreference = 'Stop'

function B64([string]$s) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }
function Write-Reply($id, $reply) {
  $json = ConvertTo-Json -InputObject $reply -Compress -Depth 100
  [Console]::Out.WriteLine((ConvertTo-Json -InputObject @{ id = $id; b64 = (B64 $json) } -Compress))
  [Console]::Out.Flush()
}

# A ConstrainedLanguage PowerShell cannot load the input code: answer 'constrained' and end.
if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
  $line = [Console]::In.ReadLine()
  $id = $null
  try { $id = ($line | ConvertFrom-Json).id } catch { }
  if ($null -ne $line) { Write-Reply $id @{ ok = $false; code = 'constrained'; state = @{ unreadable = $true } } }
  exit 0
}

$native = @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ApdNative {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public uint data; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder name, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int max);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int index, StringBuilder info, int len, out int needed);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, uint flags, StringBuilder name, ref uint size);
  [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h, out long created, out long ended, out long kernel, out long user);
  [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr h, uint access, out IntPtr token);
  [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token, int cls, out int info, int len, out int ret);

  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static string ClassOf(IntPtr h) { var sb = new StringBuilder(256); GetClassName(h, sb, 256); return sb.ToString(); }
  public static string TitleOf(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }

  // { exe path, start time, the file name it was built with } of a process, or null when it cannot be opened.
  public static string[] Info(uint pid) {
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return null;
    try {
      var sb = new StringBuilder(1024); uint n = 1024; long c, e, k, u;
      if (!QueryFullProcessImageName(p, 0, sb, ref n) || !GetProcessTimes(p, out c, out e, out k, out u)) return null;
      string orig = "";
      try { orig = System.Diagnostics.FileVersionInfo.GetVersionInfo(sb.ToString()).OriginalFilename ?? ""; } catch { }
      return new string[] { sb.ToString(), c.ToString(), orig };
    } finally { CloseHandle(p); }
  }
  static int Elevated(IntPtr proc) {
    IntPtr t; if (!OpenProcessToken(proc, 0x0008, out t)) return -1;
    try { int v, r; return GetTokenInformation(t, 20, out v, 4, out r) ? (v != 0 ? 1 : 0) : -1; } finally { CloseHandle(t); }
  }
  // True when the process runs above this helper (elevated while the helper is not) or cannot be checked.
  public static bool Above(uint pid) {
    int self = Elevated(GetCurrentProcess());
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return true;
    try { int e = Elevated(p); return e < 0 || (e == 1 && self != 1); } finally { CloseHandle(p); }
  }
  // True when the input desktop is not this session's normal desktop: locked, the sign-in screen or the secure desktop.
  public static bool Locked() {
    IntPtr d = OpenInputDesktop(0, false, 0x0001);
    if (d == IntPtr.Zero) return true;
    try {
      var sb = new StringBuilder(256); int need;
      if (!GetUserObjectInformation(d, 2, sb, 512, out need)) return true;
      return !string.Equals(sb.ToString(), "Default", StringComparison.OrdinalIgnoreCase);
    } finally { CloseDesktop(d); }
  }
  public static bool Matches(long h, uint pid, string exe, string started) {
    IntPtr f = GetForegroundWindow();
    if (f.ToInt64() != h || Pid(f) != pid) return false;
    string[] i = Info(pid);
    return i != null && string.Equals(i[0], exe, StringComparison.OrdinalIgnoreCase) && i[1] == started;
  }
  static uint Send(ushort vk, ushort scan, uint flags) {
    INPUT[] a = new INPUT[1];
    a[0].type = 1; a[0].u.ki.vk = vk; a[0].u.ki.scan = scan; a[0].u.ki.flags = flags;
    return SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
  // One input event with the binding checked right before it and right after it. 0 done, 1 moved, 2 blocked.
  public static int Key(ushort vk, ushort scan, uint flags, long h, uint pid, string exe, string started) {
    if (!Matches(h, pid, exe, started)) return 1;
    uint sent = Send(vk, scan, flags);
    if (!Matches(h, pid, exe, started)) return 1;
    return sent == 1 ? 0 : 2;
  }
  // A key-up only, never checked: used to let go of keys after a stop.
  public static void Up(ushort vk) { Send(vk, 0, 2); }
  public static void Release() { foreach (ushort vk in new ushort[] { 0x10, 0x11, 0x12, 0xA0, 0xA1, 0xA2, 0xA3, 0xA4, 0xA5, 0x5B, 0x5C }) Up(vk); }
}
'@

$ready = $true
try {
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  Add-Type -TypeDefinition $native -Language CSharp
} catch { $ready = $false }

$AE = [Windows.Automation.AutomationElement]
$MAXN = 600; $MAXD = 20; $CHUNK = 8
$script:refs = @{}; $script:count = 0

function Clip($s, $n) { $t = [string]$s; if ($t.Length -gt $n) { $t.Substring(0, $n) } else { $t } }
function Role($c) { [string]$c.ControlType.ProgrammaticName -replace '^ControlType\.', '' }
function Pat($el, $pattern) { $o = $null; if ($el.TryGetCurrentPattern($pattern, [ref]$o)) { return $o }; return $null }
function Fail($code) { @{ ok = $false; code = $code } }
function Done { @{ ok = $true } }

function Get-State {
  $s = @{ handle = $null; pid = $null; exe = $null; orig = ''; started = $null; class = ''; title = ''; focused = $null; isPassword = $false; secure = $false; locked = $false; unreadable = $false }
  $s.locked = [ApdNative]::Locked()
  $h = [ApdNative]::GetForegroundWindow()
  if ($h -eq [IntPtr]::Zero) { $s.unreadable = $true; return $s }
  $p = [ApdNative]::Pid($h)
  $s.handle = $h.ToInt64(); $s.pid = [long]$p
  $s.class = [ApdNative]::ClassOf($h); $s.title = Clip ([ApdNative]::TitleOf($h)) 200
  $i = [ApdNative]::Info($p)
  if ($null -eq $i -or [ApdNative]::Above($p)) { $s.unreadable = $true } else { $s.exe = $i[0]; $s.started = $i[1]; $s.orig = $i[2] }
  try {
    $f = $AE::FocusedElement
    if ($null -ne $f) {
      $c = $f.Current
      $s.isPassword = [bool]$c.IsPassword
      $s.focused = @{ role = (Role $c); name = (Clip $c.Name 120); isPassword = $s.isPassword; secure = $false }
    }
  } catch { }
  return $s
}

# The binding sent with the call, and whether it is the foreground window now.
function Bind($a) {
  $w = $a.win
  if ($null -eq $w -or $null -eq $w.handle -or $null -eq $w.pid -or $null -eq $w.exe -or $null -eq $w.started) { return $null }
  return @{ h = [long]$w.handle; pid = [uint32]$w.pid; exe = [string]$w.exe; started = [string]$w.started }
}
function Bound($b) { [ApdNative]::Matches($b.h, $b.pid, $b.exe, $b.started) }
function Press($b, $vk, $scan, $flags) { [ApdNative]::Key([uint16]$vk, [uint16]$scan, [uint32]$flags, $b.h, $b.pid, $b.exe, $b.started) }
function Stopped($r) { if ($r -eq 1) { Fail 'moved' } else { Fail 'blocked' } }

function Do-Windows {
  $fg = [ApdNative]::GetForegroundWindow().ToInt64()
  $list = [Collections.ArrayList]::new()
  foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition)) {
    try {
      $c = $w.Current
      if ($c.NativeWindowHandle -eq 0 -or $c.IsOffscreen) { continue }
      $p = [uint32]$c.ProcessId
      $i = [ApdNative]::Info($p)
      if ($null -eq $i) { continue }
      $h = [long]$c.NativeWindowHandle
      [void]$list.Add(@{ handle = $h; pid = [long]$p; exe = $i[0]; orig = $i[2]; started = $i[1]; class = [string]$c.ClassName; title = (Clip $c.Name 200); foreground = ($h -eq $fg); unreadable = [ApdNative]::Above($p) })
    } catch { }
  }
  return @{ ok = $true; windows = $list }
}

function Acts($el) {
  $a = [Collections.ArrayList]::new()
  if ((Pat $el ([Windows.Automation.InvokePattern]::Pattern)) -or (Pat $el ([Windows.Automation.SelectionItemPattern]::Pattern)) -or
      (Pat $el ([Windows.Automation.TogglePattern]::Pattern)) -or (Pat $el ([Windows.Automation.ExpandCollapsePattern]::Pattern))) { [void]$a.Add('click') }
  $vp = Pat $el ([Windows.Automation.ValuePattern]::Pattern)
  if ($null -ne $vp -and -not $vp.Current.IsReadOnly) { [void]$a.Add('set'); [void]$a.Add('type') }
  elseif ($el.Current.IsKeyboardFocusable -and (Role $el.Current) -in 'Edit', 'Document', 'ComboBox') { [void]$a.Add('type') }
  if ((Pat $el ([Windows.Automation.ScrollPattern]::Pattern)) -or (Pat $el ([Windows.Automation.ScrollItemPattern]::Pattern))) { [void]$a.Add('scroll') }
  return , $a
}

function Walk($el, $depth) {
  $script:count++
  $ref = [string]$script:count
  $script:refs[$ref] = $el
  $c = $el.Current
  $pw = [bool]$c.IsPassword
  $n = @{ ref = $ref; role = (Role $c); name = (Clip $c.Name 200); enabled = [bool]$c.IsEnabled; focused = [bool]$c.HasKeyboardFocus; password = $pw; acts = (Acts $el); children = [Collections.ArrayList]::new() }
  if (-not $pw) {
    $vp = Pat $el ([Windows.Automation.ValuePattern]::Pattern)
    if ($null -ne $vp) { $n.value = Clip $vp.Current.Value 200 }
  }
  $tp = Pat $el ([Windows.Automation.TogglePattern]::Pattern)
  if ($null -ne $tp) { $n.checked = ([string]$tp.Current.ToggleState -eq 'On') }
  if ($depth -lt $MAXD) {
    try {
      $walker = [Windows.Automation.TreeWalker]::ControlViewWalker
      $k = $walker.GetFirstChild($el)
      while ($null -ne $k -and $script:count -lt $MAXN) {
        try { if (-not $k.Current.IsOffscreen) { [void]$n.children.Add((Walk $k ($depth + 1))) } } catch { }
        $k = $walker.GetNextSibling($k)
      }
    } catch { }
  }
  return $n
}

function Do-Tree($a) {
  $b = Bind $a
  if ($null -eq $b) { return Fail 'args' }
  $el = $AE::FromHandle([IntPtr]$b.h)
  $p = [uint32]$el.Current.ProcessId
  $i = [ApdNative]::Info($p)
  if ($null -eq $i -or [ApdNative]::Above($p)) { return Fail 'unreadable' }
  if ($p -ne $b.pid -or $i[0] -ne $b.exe -or $i[1] -ne $b.started) { return Fail 'moved' }
  $script:refs = @{}; $script:count = 0
  $tree = Walk $el 0
  return @{ ok = $true; tree = $tree }
}

# Bring the bound window to the front (the owner allowed it at the desk, so the desk's own window is in front).
# Nothing is typed or clicked here; the caller reads 'state' until the bound window is the foreground one.
function Do-Front($a) {
  $b = Bind $a
  if ($null -eq $b) { return Fail 'args' }
  $el = $AE::FromHandle([IntPtr]$b.h)
  $p = [uint32]$el.Current.ProcessId
  $i = [ApdNative]::Info($p)
  if ($null -eq $i -or [ApdNative]::Above($p)) { return Fail 'unreadable' }
  if ($p -ne $b.pid -or $i[0] -ne $b.exe -or $i[1] -ne $b.started) { return Fail 'moved' }
  $wp = Pat $el ([Windows.Automation.WindowPattern]::Pattern)
  if ($null -ne $wp -and [string]$wp.Current.WindowVisualState -eq 'Minimized') { $wp.SetWindowVisualState([Windows.Automation.WindowVisualState]::Normal) }
  $el.SetFocus()
  return Done
}

function Type-Text($b, $el, $text) {
  $id = [string]::Join('.', $el.GetRuntimeId())
  for ($i = 0; $i -lt $text.Length; $i += $CHUNK) {
    $f = $AE::FocusedElement
    if ($null -eq $f -or [string]::Join('.', $f.GetRuntimeId()) -ne $id) { return Fail 'moved' }
    if ($f.Current.IsPassword) { return Fail 'password' }
    foreach ($ch in $text.Substring($i, [Math]::Min($CHUNK, $text.Length - $i)).ToCharArray()) {
      foreach ($up in 0, 2) {
        $r = Press $b 0 ([int][char]$ch) (4 -bor $up)
        if ($r -ne 0) { return Stopped $r }
      }
    }
    Start-Sleep -Milliseconds 15
  }
  return Done
}

function Do-Act($a) {
  $b = Bind $a
  if ($null -eq $b) { return Fail 'args' }
  $verb = [string]$a.verb; $arg = [string]$a.arg
  $el = $script:refs[[string]$a.ref]
  if ($null -eq $el) { return Fail 'stale' }
  if (-not (Bound $b)) { return Fail 'moved' }
  $c = $el.Current
  if ([uint32]$c.ProcessId -ne $b.pid) { return Fail 'moved' }
  if ($c.IsPassword) { return Fail 'password' }
  if ($verb -eq 'click') {
    $p = Pat $el ([Windows.Automation.InvokePattern]::Pattern); if ($p) { $p.Invoke(); return Done }
    $p = Pat $el ([Windows.Automation.SelectionItemPattern]::Pattern); if ($p) { $p.Select(); return Done }
    $p = Pat $el ([Windows.Automation.TogglePattern]::Pattern); if ($p) { $p.Toggle(); return Done }
    $p = Pat $el ([Windows.Automation.ExpandCollapsePattern]::Pattern)
    if ($p) { if ([string]$p.Current.ExpandCollapseState -eq 'Collapsed') { $p.Expand() } else { $p.Collapse() }; return Done }
    return Fail 'unsupported'
  }
  if ($verb -eq 'set' -or $verb -eq 'type') {
    $vp = Pat $el ([Windows.Automation.ValuePattern]::Pattern)
    if ($null -ne $vp -and -not $vp.Current.IsReadOnly) {
      if ($verb -eq 'set') { $vp.SetValue($arg) } else { $vp.SetValue([string]$vp.Current.Value + $arg) }
      return Done
    }
    if ($verb -eq 'set' -or -not $c.IsKeyboardFocusable) { return Fail 'unsupported' }
    $el.SetFocus()
    return Type-Text $b $el $arg
  }
  if ($verb -eq 'scroll') {
    $sp = Pat $el ([Windows.Automation.ScrollPattern]::Pattern)
    if ($sp) {
      $none = [Windows.Automation.ScrollAmount]::NoAmount
      $back = [Windows.Automation.ScrollAmount]::LargeDecrement; $fwd = [Windows.Automation.ScrollAmount]::LargeIncrement
      if ($arg -eq 'up') { $sp.Scroll($none, $back) } elseif ($arg -eq 'left') { $sp.Scroll($back, $none) }
      elseif ($arg -eq 'right') { $sp.Scroll($fwd, $none) } else { $sp.Scroll($none, $fwd) }
      return Done
    }
    $si = Pat $el ([Windows.Automation.ScrollItemPattern]::Pattern); if ($si) { $si.ScrollIntoView(); return Done }
    return Fail 'unsupported'
  }
  return Fail 'verb'
}

$VK = @{ tab = 0x09; enter = 0x0D; esc = 0x1B; backspace = 0x08; delete = 0x2E; insert = 0x2D; space = 0x20; home = 0x24; end = 0x23; pgup = 0x21; pgdn = 0x22; left = 0x25; up = 0x26; right = 0x27; down = 0x28 }
$EXT = @('delete', 'insert', 'home', 'end', 'pgup', 'pgdn', 'left', 'up', 'right', 'down')
$ALIAS = @{ escape = 'esc'; return = 'enter'; del = 'delete'; ins = 'insert'; back = 'backspace'; pageup = 'pgup'; pagedown = 'pgdn'; arrowleft = 'left'; arrowright = 'right'; arrowup = 'up'; arrowdown = 'down'; control = 'ctrl' }
$MODS = @{ ctrl = 0x11; shift = 0x10; alt = 0x12 }
# Never pressed: paste and the clipboard keys, and the Windows key (as a modifier name it is unknown, so refused).
$NEVER = @('ctrl+v', 'shift+insert', 'ctrl+c', 'ctrl+x', 'ctrl+insert', 'shift+delete')

function Do-Key($a) {
  $b = Bind $a
  if ($null -eq $b) { return Fail 'args' }
  $parts = @(([string]$a.name).ToLowerInvariant() -split '\+' | ForEach-Object { $t = $_.Trim(); if ($ALIAS.ContainsKey($t)) { $ALIAS[$t] } else { $t } } | Where-Object { $_ })
  if ($parts.Count -lt 1 -or $parts.Count -gt 2) { return Fail 'refused' }
  $main = $parts[-1]; $mod = $null
  if ($parts.Count -eq 2) { if (-not $MODS.ContainsKey($parts[0])) { return Fail 'refused' }; $mod = $parts[0] }
  if ($NEVER -contains ($parts -join '+')) { return Fail 'refused' }
  $vk = $null; $flags = 0
  if ($VK.ContainsKey($main)) { $vk = $VK[$main]; if ($EXT -contains $main) { $flags = 1 } }
  elseif ($main -match '^f([1-9]|1[0-9]|2[0-4])$') { $vk = 0x6F + [int]$matches[1] }
  elseif ($null -ne $mod -and $main -match '^[a-z0-9]$') { $vk = [int][char]$main.ToUpperInvariant() }
  if ($null -eq $vk) { return Fail 'refused' }
  if (-not (Bound $b)) { return Fail 'moved' }
  $down = [Collections.ArrayList]::new()
  $plan = @()
  if ($mod) { $plan += , @($MODS[$mod], 0) }
  $plan += , @($vk, $flags); $plan += , @($vk, ($flags -bor 2))
  if ($mod) { $plan += , @($MODS[$mod], 2) }
  foreach ($e in $plan) {
    if (($e[1] -band 2) -eq 0) { [void]$down.Add($e[0]) } else { $down.Remove($e[0]) }
    $r = Press $b $e[0] 0 $e[1]
    if ($r -ne 0) { foreach ($k in $down) { [ApdNative]::Up([uint16]$k) }; return Stopped $r }
  }
  return Done
}

function Invoke-Verb($verb, $a) {
  switch ($verb) {
    'windows' { return Do-Windows }
    'tree' { return Do-Tree $a }
    'act' { return Do-Act $a }
    'key' { return Do-Key $a }
    'state' { return Done }
    'front' { return Do-Front $a }
    'release' { [ApdNative]::Release(); return Done }
  }
  return Fail 'verb'
}

$deadline = $null
$ms = 0.0
if ([double]::TryParse([string]$env:APD_HELPER_MS, [ref]$ms) -and $ms -gt 0) { $deadline = [DateTime]::UtcNow.AddMilliseconds($ms) }
$stdin = [IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)

while ($true) {
  $wait = -1
  if ($null -ne $deadline) {
    $left = ($deadline - [DateTime]::UtcNow).TotalMilliseconds
    if ($left -le 0) { break }
    $wait = [int][Math]::Min($left, 2147483646)
  }
  $task = $stdin.ReadLineAsync()
  if (-not $task.Wait($wait)) { break }
  $line = $task.Result
  if ($null -eq $line) { break }
  if ($line.Trim() -eq '') { continue }
  $id = $null; $reply = $null
  try {
    $req = $line | ConvertFrom-Json
    $id = $req.id
    $a = $null
    if ($req.args) { $a = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([string]$req.args)) | ConvertFrom-Json }
    if (-not $ready) { $reply = Fail 'failed' } else { $reply = Invoke-Verb ([string]$req.verb) $a }
  } catch {
    if ([string]$_.Exception -like '*ElementNotAvailable*') { $reply = Fail 'gone' } else { $reply = Fail 'failed' }
  }
  try { if ($ready) { $reply.state = Get-State } else { $reply.state = @{ unreadable = $true } } } catch { $reply.state = @{ unreadable = $true } }
  Write-Reply $id $reply
}
[Environment]::Exit(0)

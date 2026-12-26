# 애드온 시세를 30분마다 새로 받는 윈도우 예약 작업을 만든다. 관리자 권한은 필요 없다.
#   등록: .\install_prices.ps1 -AddOn "E:\Games\World of Warcraft\_forever_\Interface\AddOns\ForeverHerb"
#   해제: .\install_prices.ps1 -Remove
param([string]$AddOn, [string]$Folder = (Join-Path $env:USERPROFILE 'forever-herb-prices'), [switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'ForeverHerb 시세 갱신'

if ($Remove) {
    Unregister-ScheduledTask -TaskName $name -Confirm:$false
    "예약 작업을 지웠습니다. $Folder 폴더는 직접 지우세요."
    return
}
if (-not $AddOn -or -not (Test-Path -LiteralPath (Join-Path $AddOn 'Prices.lua'))) { throw '-AddOn에 게임의 ForeverHerb 애드온 폴더를 적으세요.' }
$node = (Get-Command node -ErrorAction Stop).Source

New-Item -ItemType Directory -Force $Folder | Out-Null
foreach ($f in 'build_addon.js', 'data.js', 'ore.js', 'mats.js', 'items.js', 'recipes.js', 'route.js', 'split.js') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f) -Destination $Folder -Force
}
# 게임 중에 검은 창이 뜨지 않도록 wscript로 숨겨서 돌린다. 경로에 한글이 있어도 되게 UTF-16으로 쓴다
$run = '"""' + $node + '"" ""' + (Join-Path $Folder 'build_addon.js') + '"" auto ""' + $AddOn.TrimEnd('\') + '"""'
Set-Content -LiteralPath (Join-Path $Folder 'run.vbs') -Encoding Unicode -Value "WScript.Quit CreateObject(""WScript.Shell"").Run($run, 0, True)"

$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\wscript.exe" -Argument ('//B //Nologo "' + (Join-Path $Folder 'run.vbs') + '"') -WorkingDirectory $Folder
$often = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes 30)
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $often, $logon -Settings $set -Description '약초 길잡이 애드온의 경매장 시세를 새로 받는다. 결과는 last-run.txt에 남는다.' -Force | Out-Null
"등록했습니다. 30분마다 확인하고, 새 시세가 나왔을 때만 바꿉니다. 기록: $(Join-Path $Folder 'last-run.txt')"

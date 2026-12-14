param([ValidateSet('Start','Stop','ResetPassword','ShowPassword','Prepare','Build','Rebuild')][string]$Action='Start')
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$root=(Get-Location).Path
$local=Join-Path $root '.local'
$tools=Join-Path $local 'tools'
$data=Join-Path $local 'postgres'
$login=Join-Path $local 'initial-login.xml'
$bin=Join-Path $tools 'node_modules\@embedded-postgres\windows-x64\native\bin'
$node=Join-Path $tools 'node_modules\node\bin\node.exe'
$ctl=Join-Path $bin 'pg_ctl.exe'
function Check([string]$what){if($LASTEXITCODE -ne 0){throw "$what failed ($LASTEXITCODE)"}}
if($Action -eq 'ShowPassword'){
 if(!(Test-Path $login)){throw 'Use -Action ResetPassword to set a new password.'}
 $cred=Import-Clixml -LiteralPath $login
 Write-Host 'Initial credentials only. If the password was changed in Account, use the new password.'
 Write-Host $cred.UserName
 Write-Host $cred.GetNetworkCredential().Password
 return
}
function StopApp {
 foreach($name in 'web','worker'){
  $file=Join-Path $local "$name.pid"
  if(Test-Path $file){
   $proc=Get-Process -Id ([int](Get-Content $file)) -ErrorAction SilentlyContinue
   if($proc -and $proc.Path -eq $node){Stop-Process -Id $proc.Id; $proc.WaitForExit(10000)|Out-Null}
   Remove-Item -LiteralPath $file
  }
 }
}
if($Action -eq 'Stop'){
 StopApp
 if(Test-Path "$data\postmaster.pid"){& $ctl -D $data -m fast -w stop;Check 'Database stop'}
 return
}
New-Item -ItemType Directory -Force -Path $tools|Out-Null
if(!(Test-Path $node) -or !(Test-Path $ctl)){
 npm.cmd install --prefix $tools node@24.24.0 @embedded-postgres/windows-x64@17.12.0-beta.19 --no-audit --no-fund
 Check 'Portable tool installation'
}
$env:Path="$(Split-Path $node);$env:Path"
$env:NEXT_TELEMETRY_DISABLED='1'
if(!(Test-Path '.env')){& $node scripts/setup.mjs;Check 'Environment setup'}
$vars=@{}
foreach($line in Get-Content .env){if($line -match '^([A-Z_]+)=(.*)$'){$vars[$matches[1]]=$matches[2]}}
if($vars.APP_ORIGIN -ne 'http://127.0.0.1:3000'){throw 'The portable launcher uses APP_ORIGIN=http://127.0.0.1:3000. Use the manual guide for other origins.'}
if(!$vars.POSTGRES_PASSWORD){throw 'Set POSTGRES_PASSWORD in .env'}
$env:DATABASE_URL='postgresql://manager:'+$vars.POSTGRES_PASSWORD+'@127.0.0.1:55439/postgres'
if(!(Test-Path 'node_modules/next') -or $Action -eq 'Rebuild'){StopApp;npm.cmd ci;Check 'Dependency installation'}
if(!(Test-Path "$data\PG_VERSION")){
 $pwfile=Join-Path $local 'init-password'
 try{
  Set-Content -LiteralPath $pwfile -Value $vars.POSTGRES_PASSWORD -Encoding Ascii
  & "$bin\initdb.exe" -D $data -U manager -A scram-sha-256 "--pwfile=$pwfile" --locale=C -E UTF8
  Check 'Database initialization'
 }finally{Remove-Item -LiteralPath $pwfile -ErrorAction SilentlyContinue}
}
& $ctl -D $data status *> $null
if($LASTEXITCODE -ne 0){
 $process=Start-Process "$bin\postgres.exe" -ArgumentList "-D ""$data"" -h 127.0.0.1 -p 55439" -WindowStyle Hidden -RedirectStandardError "$local\postgres.log" -PassThru
 for($i=0;$i -lt 60;$i++){
  Start-Sleep -Milliseconds 500
  if($process.HasExited){throw "Database startup failed. See $local\postgres.log"}
  if((Test-Path "$data\postmaster.pid") -and ((Get-Content "$data\postmaster.pid" -Tail 1) -match 'ready')){break}
 }
}
$env:PROVISION_RUNTIME_PASSWORD=$vars.APP_DB_PASSWORD
& $node --import tsx scripts/admin.ts migrate;Check 'Migration'
Remove-Item Env:PROVISION_RUNTIME_PASSWORD -ErrorAction SilentlyContinue
$count=& $node --input-type=module -e "import pg from 'pg';const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();console.log((await c.query('select count(*) from users')).rows[0].count);await c.end()"
Check 'Account check'
if($Action -eq 'ResetPassword' -or [int]$count -eq 0){
 $name=$vars.ADMIN_NAME
 if(!$name){$name='admin'}
 if($Action -eq 'ResetPassword'){$secure=Read-Host 'New password (12 to 256 characters)' -AsSecureString}
 else{
  $bytes=New-Object byte[] 24
  $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes);$rng.Dispose()
  $secure=ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force
 }
 $credential=New-Object Management.Automation.PSCredential($name,$secure)
 try{$env:ADMIN_PASSWORD=$credential.GetNetworkCredential().Password;& $node --import tsx scripts/admin.ts admin;Check 'Administrator setup'}
 finally{Remove-Item Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue}
 if($Action -eq 'ResetPassword'){Remove-Item -LiteralPath $login -ErrorAction SilentlyContinue;return}
 $credential|Export-Clixml -LiteralPath $login
}
if($Action -eq 'Prepare'){Write-Host 'Database ready on 127.0.0.1 port 55439';return}
StopApp
if(!(Test-Path '.next/BUILD_ID') -or $Action -in 'Build','Rebuild'){& $node node_modules/next/dist/bin/next build --webpack;Check 'Production build'}
if($vars.APP_DB_PASSWORD){$env:DATABASE_URL='postgresql://manager_app:'+$vars.APP_DB_PASSWORD+'@127.0.0.1:55439/postgres'}
$env:NODE_ENV='production'
foreach($name in 'worker','web'){
 $arguments=if($name -eq 'worker'){'--import tsx scripts/worker.ts'}else{'node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000'}
 $proc=Start-Process $node -ArgumentList $arguments -WindowStyle Hidden -RedirectStandardOutput "$local\$name.log" -RedirectStandardError "$local\$name.err.log" -PassThru
 Set-Content "$local\$name.pid" $proc.Id
 if($name -eq 'worker'){$worker=$proc}
}
for($i=0;$i -lt 40;$i++){
 Start-Sleep -Milliseconds 500
 if($worker.HasExited){throw "Worker startup failed. See $local\worker.err.log"}
 if($proc.HasExited){throw "Web startup failed. See $local\web.err.log"}
 try{if((Invoke-WebRequest -UseBasicParsing http://127.0.0.1:3000/ -TimeoutSec 2).StatusCode -eq 200){break}}catch{}
}
if($i -eq 40){throw 'Startup timed out. Inspect .local logs.'}
Write-Host 'Open http://127.0.0.1:3000/'
if(Test-Path $login){Write-Host 'For first login only, run scripts\windows.ps1 -Action ShowPassword privately. Change the password in Account or use -Action ResetPassword.'}

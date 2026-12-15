param(
  [Parameter(Mandatory = $true)]
  [string]$Server, # 例如 root@your-server-ip
  [string]$Port = "22",
  [string]$RemoteDir = "/opt/texas-holdem-friends",
  [string]$TablePassword = "666"
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "1/4 构建全量生产产物..." -ForegroundColor Cyan
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "构建失败" }

$StageDir = Join-Path $RepoRoot ".deploy-stage"
$TarPath = Join-Path $RepoRoot "texas-holdem-dist.tar.gz"
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
if (Test-Path $TarPath) { Remove-Item $TarPath -Force }

New-Item -ItemType Directory -Force -Path "$StageDir\shared", "$StageDir\server", "$StageDir\client" | Out-Null
Copy-Item "package.json", "package-lock.json" "$StageDir\"
Copy-Item "shared\package.json" "$StageDir\shared\"
Copy-Item "shared\dist" "$StageDir\shared\dist" -Recurse
Copy-Item "server\package.json" "$StageDir\server\"
Copy-Item "server\dist" "$StageDir\server\dist" -Recurse
Copy-Item "client\package.json" "$StageDir\client\"
Copy-Item "client\dist" "$StageDir\client\dist" -Recurse
Copy-Item "deploy\texas-holdem.service" "$StageDir\"

Write-Host "2/4 打包产物..." -ForegroundColor Cyan
tar -czf $TarPath -C $StageDir .
Remove-Item $StageDir -Recurse -Force

Write-Host "3/4 上传到 $Server ..." -ForegroundColor Cyan
scp -P $Port $TarPath "${Server}:/tmp/texas-holdem-dist.tar.gz"
if ($LASTEXITCODE -ne 0) { throw "上传失败" }
Remove-Item $TarPath -Force

Write-Host "4/4 远端解压、安装生产依赖并重启服务..." -ForegroundColor Cyan
$RemoteCmd = @"
set -e
mkdir -p $RemoteDir
tar -xzf /tmp/texas-holdem-dist.tar.gz -C $RemoteDir
rm -f /tmp/texas-holdem-dist.tar.gz
cd $RemoteDir
npm install --omit=dev
sed -i 's/Environment=TABLE_PASSWORD=666/Environment=TABLE_PASSWORD=$TablePassword/' $RemoteDir/texas-holdem.service
cp $RemoteDir/texas-holdem.service /etc/systemd/system/texas-holdem.service
systemctl daemon-reload
systemctl enable texas-holdem
systemctl restart texas-holdem
systemctl status texas-holdem --no-pager -l
"@

ssh -p $Port $Server $RemoteCmd
Write-Host "部署完成！服务运行在 3001 端口，进桌密码：$TablePassword" -ForegroundColor Green

# Chạy cả 2 frontend app cùng lúc
# patient-app  → http://localhost:5173
# doctor-admin-app → http://localhost:5174
#
# Cách dùng: cd d:\KLTN\lamlai\frontend; .\dev.ps1

Write-Host "Starting patient-app   on http://localhost:5173" -ForegroundColor Cyan
Write-Host "Starting doctor-admin  on http://localhost:5174" -ForegroundColor Yellow
Write-Host "Press Ctrl+C to stop both" -ForegroundColor Gray
Write-Host ""

# Chạy 2 job song song
$patient = Start-Job -ScriptBlock {
    Set-Location "d:\KLTN\lamlai\frontend"
    pnpm --filter patient-app exec vite --port 5173 --strictPort
}

$doctor = Start-Job -ScriptBlock {
    Set-Location "d:\KLTN\lamlai\frontend"
    pnpm --filter doctor-admin-app exec vite --port 5174 --strictPort
}

# Stream output từ cả 2 job
try {
    while ($true) {
        Receive-Job $patient | ForEach-Object { Write-Host "[patient ]  $_" -ForegroundColor Cyan }
        Receive-Job $doctor  | ForEach-Object { Write-Host "[doctor  ]  $_" -ForegroundColor Yellow }
        Start-Sleep -Milliseconds 300
    }
} finally {
    Stop-Job $patient, $doctor
    Remove-Job $patient, $doctor
    Write-Host "Both servers stopped." -ForegroundColor Red
}

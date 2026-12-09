while ($true) {
  ssh -N -i "$HOME\.ssh\hrmgo_tunnel" `
      -o ServerAliveInterval=30 -o ServerAliveCountMax=3 `
      -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=yes `
      -R 127.0.0.1:18080:127.0.0.1:8080 tunnel@141.147.169.225
  Start-Sleep -Seconds 10
}
schtasks /Create /TN "hrmgo-tunnel" /SC ONLOGON /RL LIMITED /TR "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\hrmgo\tunnel.ps1"
schtasks /Run /TN "hrmgo-tunnel"
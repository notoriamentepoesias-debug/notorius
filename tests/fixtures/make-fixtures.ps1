# Gera fixtures próprias e sintéticas (nenhum conteúdo de terceiros):
# fala.wav (TTS do Windows, voz pt-BR) e video.mp4 (padrão de teste + fala), 1280x720.
param([string]$Out)
New-Item -ItemType Directory -Force $Out | Out-Null
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq 'pt-BR' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$s.SetOutputToWaveFile((Join-Path $Out 'fala.wav'))
$s.Speak('Bem-vindo ao Dourado Studio. Hoje vamos contar a história de Davi e Golias. Esta é uma gravação de teste.')
$s.Dispose()

$ErrorActionPreference='Stop'
Set-Location "$PSScriptRoot/.."
New-Item -ItemType Directory -Force build | Out-Null
$speech=New-Object -ComObject SAPI.SpVoice
$speech.Voice=$speech.GetVoices("Language=419").Item(0)
$file=New-Object -ComObject SAPI.SpFileStream
$file.Format.Type=18
$file.Open("$pwd/build/test.wav",3,$false)
try {
    $speech.AudioOutputStream=$file
    $speech.Speak("Привет. Сегодня хорошая погода. Проверяем, как работает распознавание речи без интернета.") | Out-Null
} finally { $file.Close() }

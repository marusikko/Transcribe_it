param([string]$Sdk=$env:ANDROID_HOME)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if (!$Sdk) { $Sdk="$env:LOCALAPPDATA/Android/Sdk" }
$tools="$Sdk/build-tools/36.0.0"
$platform="$Sdk/platforms/android-36.1/android.jar"
$jdk=if($env:JAVA_HOME){$env:JAVA_HOME}else{'C:/Program Files/Java/jdk-21'}
function Invoke-BuildStep([string]$program){
    & $program @args
    if($LASTEXITCODE -ne 0){throw "$program failed ($LASTEXITCODE)"}
}
$work="build/run-$([DateTime]::Now.Ticks)"
New-Item -ItemType Directory -Force "$work/classes","$work/java" | Out-Null
if(!(Test-Path assets/en-ru-uk.tzf.gz)){
    Invoke-WebRequest "https://dkaraush.github.io/tinyasr/models/en-ru-uk.tzf.gz" -OutFile "$work/model.gz"
    if((Get-FileHash "$work/model.gz").Hash -ne '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'){throw "Incorrect TinyASR pack"}
    Copy-Item "$work/model.gz" assets/en-ru-uk.tzf.gz
}
if((Get-FileHash assets/en-ru-uk.tzf.gz).Hash -ne '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'){throw "Incorrect TinyASR pack"}
Invoke-BuildStep "$tools/aapt2.exe" compile --dir res -o "$work/res.zip"
Invoke-BuildStep "$tools/aapt2.exe" link -I $platform --manifest AndroidManifest.xml --java "$work/java" -A assets -0 gz -o "$work/base.apk" "$work/res.zip"
$sources=Get-ChildItem src,"$work/java" -Filter *.java -Recurse | ForEach-Object FullName
Invoke-BuildStep "$jdk/bin/javac.exe" -encoding UTF-8 --release 17 -classpath $platform -d "$work/classes" @sources
Invoke-BuildStep "$jdk/bin/jar.exe" cf "$work/app.jar" -C "$work/classes" .
Invoke-BuildStep "$jdk/bin/java.exe" -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --lib $platform --min-api 28 --output $work "$work/app.jar"
Invoke-BuildStep "$jdk/bin/jar.exe" uf "$work/base.apk" -C $work classes.dex
Invoke-BuildStep "$tools/zipalign.exe" -f 4 "$work/base.apk" "$work/aligned.apk"
$key="$HOME/.android/debug.keystore"
if(!(Test-Path $key)){
    $key="build/debug.keystore"
    if(!(Test-Path $key)){Invoke-BuildStep "$jdk/bin/keytool.exe" -genkeypair -keystore $key -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug" -storepass android -keypass android}
}
$name="build/Transcribe_it.apk"
Invoke-BuildStep "$jdk/bin/java.exe" -jar "$tools/lib/apksigner.jar" sign --ks $key --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out $name "$work/aligned.apk"
Invoke-BuildStep "$jdk/bin/java.exe" -jar "$tools/lib/apksigner.jar" verify --verbose $name
Get-Item $name | Select-Object FullName,Length


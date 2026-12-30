# Instala CLRS SDK de verdad, lo usa y lo quita. Cambia el PATH y las aplicaciones del equipo: es para GitHub, o para un equipo de prueba.
#
# Uso: windows.ps1 <instalador>
param([Parameter(Mandatory)][string]$Instalador)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$registro = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CLRS SDK'
$carpeta = Join-Path $env:LOCALAPPDATA 'Programs\CLRS SDK'

function Comprobar([bool]$Condicion, [string]$Que) {
    if (-not $Condicion) { throw "Falla: $Que" }
    Write-Host "✓ $Que"
}

# Tal como está guardado, sin sustituir las variables que use.
function LeerPath {
    (Get-Item 'HKCU:\Environment').GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
}

function Ejecutar([string]$Programa, [string[]]$Opciones) {
    (Start-Process -FilePath $Programa -ArgumentList $Opciones -Wait -PassThru).ExitCode
}

$antes = LeerPath
$paquete = (Resolve-Path $Instalador).Path

Comprobar (-not (Test-Path $carpeta)) 'no hay ninguna instalación anterior'
Comprobar ((Ejecutar $paquete '--silencioso') -eq 0) 'se instala'
Comprobar ((Get-ItemProperty $registro).InstallLocation -eq $carpeta) 'aparece en las aplicaciones instaladas'
Comprobar ((LeerPath) -like "*$carpeta\bin*") 'la orden está en el PATH'

# Como en una terminal que se abre después.
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$trabajo = New-Item -ItemType Directory (Join-Path ([IO.Path]::GetTempPath()) "clrs-sdk-ensayo-$PID")
Push-Location $trabajo
Comprobar ((Get-Command clrs).Source -eq "$carpeta\bin\clrs.exe") 'la terminal encuentra clrs'
[IO.File]::WriteAllText("$trabajo\doble.clrs", "x = 0`nleer x`nescribir `"Doble:`", x * 2`n")
Comprobar ((('21' | clrs doble.clrs) -join "`n") -match 'Doble: 42') 'ejecuta un programa'
clrs exportar doble.clrs | Out-Null
Comprobar (('21' | .\doble.exe) -eq '> Doble: 42') 'exporta un ejecutable, que funciona'

# Un editor puede estar usando clrs al actualizar.
$editor = Start-Process -FilePath "$carpeta\bin\clrs.exe" -ArgumentList 'lsp' -PassThru -WindowStyle Hidden
Comprobar ((Ejecutar $paquete '--silencioso') -eq 0) 'se vuelve a instalar con clrs en uso'
Comprobar ((clrs --version) -match '^clrs ') 'sigue funcionando'
Comprobar (((LeerPath) -split ';' | Where-Object { $_ -eq "$carpeta\bin" }).Count -eq 1) 'no se repite en el PATH'
Comprobar ((Ejecutar $paquete @('--silencioso', '--otra')) -eq 2) 'una opción que no existe se dice sin preguntar nada'

$quitar = (Get-ItemProperty $registro).QuietUninstallString
Comprobar ($quitar -match '^"(.+)" (.+)$') 'Windows sabe cómo quitarlo'
Comprobar ((Ejecutar $Matches[1] $Matches[2]) -eq 0) 'se quita'
Comprobar (-not (Test-Path $carpeta)) 'no queda su carpeta'
Comprobar (-not (Test-Path $registro)) 'no queda en las aplicaciones instaladas'
Comprobar ((LeerPath) -ceq $antes) 'el PATH queda como estaba'
Comprobar (('21' | .\doble.exe) -eq '> Doble: 42') 'lo exportado sigue funcionando sin él'

if (-not $editor.HasExited) { $editor.Kill() }
Pop-Location
Remove-Item -Recurse -Force $trabajo

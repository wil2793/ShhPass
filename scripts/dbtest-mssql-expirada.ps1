# Crea en el contenedor shhpass-test-mssql un login que SQL Server obliga a cambiar
# (MUST_CHANGE, error 18488). Requiere haber corrido dbtest-up.ps1 o el contenedor de SQL Server.
# Uso: powershell -File scripts\dbtest-mssql-expirada.ps1
$sa = 'Prueba#2026x'
$sql = @"
IF EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'vencido') DROP LOGIN vencido;
CREATE LOGIN vencido WITH PASSWORD = 'Vieja#Clave2026' MUST_CHANGE, CHECK_EXPIRATION = ON, CHECK_POLICY = ON;
SELECT name, is_policy_checked, is_expiration_checked, LOGINPROPERTY(name, 'IsMustChange') AS must_change
FROM sys.sql_logins WHERE name = 'vencido';
"@
for ($i = 0; $i -lt 30; $i++) {
  $out = docker exec shhpass-test-mssql /opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -P $sa -Q $sql 2>&1
  if ($LASTEXITCODE -eq 0) { $out; exit 0 }
  Start-Sleep 3
}
$out
exit 1

# Levanta bases de datos temporales para probar "Probar conexión". Borrar con dbtest-down.ps1
$pw = 'Prueba#2026x'
$runs = @(
  @('shhpass-test-pg',    '55432:5432',  @('-e','POSTGRES_USER=tester','-e',"POSTGRES_PASSWORD=$pw"), 'postgres:16-alpine'),
  @('shhpass-test-mysql', '53306:3306',  @('-e',"MYSQL_ROOT_PASSWORD=$pw",'-e','MYSQL_USER=tester','-e',"MYSQL_PASSWORD=$pw"), 'mysql:8.4'),
  @('shhpass-test-maria', '53307:3306',  @('-e',"MARIADB_ROOT_PASSWORD=$pw",'-e','MARIADB_USER=tester','-e',"MARIADB_PASSWORD=$pw"), 'mariadb:11'),
  @('shhpass-test-mongo', '57017:27017', @('-e','MONGO_INITDB_ROOT_USERNAME=tester','-e',"MONGO_INITDB_ROOT_PASSWORD=$pw"), 'mongo:7'),
  @('shhpass-test-mssql', '51433:1433',  @('-e','ACCEPT_EULA=Y','-e',"MSSQL_SA_PASSWORD=$pw"), 'mcr.microsoft.com/mssql/server:2022-latest')
)
foreach ($r in $runs) {
  $args2 = @('run','-d','--name',$r[0],'-p',$r[1]) + $r[2] + @($r[3])
  & docker @args2 2>&1 | Select-Object -Last 1
}
docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}'

# Borra los contenedores e imágenes temporales creados por dbtest-up.ps1
'shhpass-test-pg','shhpass-test-mysql','shhpass-test-maria','shhpass-test-mongo','shhpass-test-mssql' | ForEach-Object {
  docker rm -f $_ 2>&1 | Out-Null
}
'postgres:16-alpine','mysql:8.4','mariadb:11','mongo:7','mcr.microsoft.com/mssql/server:2022-latest' | ForEach-Object {
  docker rmi $_ 2>&1 | Out-Null
}
docker ps -a --format '{{.Names}}'

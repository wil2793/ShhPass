# ShhPass

Administrador de contraseñas de escritorio para Windows, compatible con KeePass (`.kdbx`).
Interfaz tipo hoja de cálculo, temas, generador de contraseñas, varias bóvedas abiertas a la vez y prueba de inicio de sesión para registros de bases de datos.

- Núcleo en **Rust** (crate `keepass`) y ventana con **Tauri 2**.
- Interfaz en **React 19 + TypeScript** (Vite, zustand, i18next).
- Idiomas: español e inglés (Configuración > General).
- Versión actual: `0.1.3`.

## Descarga

**[Descargar ShhPass para Windows (instalador .exe)](https://github.com/wil2793/ShhPass/releases/latest/download/ShhPass-setup.exe)**

El enlace baja directo la última versión, sin pasar por la página de releases. Si prefieres otro formato, elige uno en "Assets" de [la última versión](https://github.com/wil2793/ShhPass/releases/latest):

| Archivo | Para qué |
| --- | --- |
| `ShhPass-setup.exe` | Instalador normal para Windows 10/11 de 64 bits. Es el recomendado y el que baja el enlace de arriba. Es el mismo archivo que `ShhPass_<versión>_x64-setup.exe`. |
| `ShhPass_<versión>_x64_es-ES.msi` | Instalador MSI en español (despliegues tipo Intune). |
| `ShhPass_<versión>_x64_en-US.msi` | Instalador MSI en inglés. |

Para instalar y actualizar, ver [Instalar](#instalar-usuario-final).

### Versiones disponibles

| Versión | Fecha | Descarga | Novedades |
| --- | --- | --- | --- |
| **0.1.3** (última) | 2026-12-28 | [Release v0.1.3](https://github.com/wil2793/ShhPass/releases/tag/v0.1.3) · [.exe](https://github.com/wil2793/ShhPass/releases/download/v0.1.3/ShhPass_0.1.3_x64-setup.exe) · [.msi es-ES](https://github.com/wil2793/ShhPass/releases/download/v0.1.3/ShhPass_0.1.3_x64_es-ES.msi) · [.msi en-US](https://github.com/wil2793/ShhPass/releases/download/v0.1.3/ShhPass_0.1.3_x64_en-US.msi) | Primera versión pública. Bloqueo por tiempo en minutos u horas (hasta 24 h), con aviso si se deja en 0. |

Cada versión nueva se publica como un release en [Releases](https://github.com/wil2793/ShhPass/releases), con sus instaladores y los hashes SHA-256 en las notas. Esta tabla se actualiza al publicar una versión nueva.

Las versiones 0.1.0 a 0.1.2 fueron compilaciones internas de desarrollo y no se publicaron.

## Qué incluye

- Abre, crea y guarda bóvedas `.kdbx` (KDBX4). Varias bóvedas a la vez.
- Vista de tabla con edición en la celda, columnas por grupo, etiquetas de color e íconos.
- Vista "Todos los registros", búsqueda por grupo o en todas las bóvedas.
- Dos modos de navegación: barra lateral o pestañas (`F9` alterna). La barra lateral se puede contraer.
- Generador de contraseñas (`Ctrl+G`).
- Importar y exportar CSV.
- Bloqueo manual y automático.
- Temas (ShhPass es el predeterminado).
- Probar conexión para registros de tipo base de datos: SQL Server, MySQL, MariaDB, PostgreSQL, MongoDB/DocumentDB y SAP HANA. En SQL Server también cambia una contraseña vencida.

Los atajos están en Configuración > Atajos. Los principales: `Ctrl+N` nuevo registro, `Ctrl+S` guardar, `Ctrl+F` buscar en el grupo, `Ctrl+Shift+F` buscar en todo, `Ctrl+C` copiar contraseña, `Ctrl+B` copiar usuario, `Ctrl+U` abrir URL, `Ctrl+T` probar conexión, `Ctrl+L` bloquear.

## Dónde se guardan los datos

| Qué | Dónde |
| --- | --- |
| Tus bóvedas | Donde tú las guardes (archivos `.kdbx`) |
| Ajustes de la app | `%APPDATA%\app.shhpass.desktop\settings.json` |

Instalar, actualizar o desinstalar el programa no toca ninguno de los dos.

## Instalar (usuario final)

Usa el instalador, no hace falta nada más:

- `ShhPass_<versión>_x64-setup.exe` (instalador normal).
- `ShhPass_<versión>_x64_es-ES.msi` / `..._en-US.msi` (para despliegues tipo Intune).

Para actualizar, ejecuta el instalador de la versión nueva encima de la anterior. El `.msi` solo actualiza si el número de versión es mayor.

El instalador no está firmado, así que Windows SmartScreen muestra una advertencia: "Más información" y luego "Ejecutar de todas formas".
También registra ShhPass como programa para abrir archivos `.kdbx`, lo que puede quitarle esa asociación a KeePass. Para evitarlo, borra `fileAssociations` en `src-tauri\tauri.conf.json` antes de compilar.

## Requisitos para desarrollar

Windows 10/11 de 64 bits con:

1. **Node.js** 20.19 o superior (incluye `npm`). Se probó con Node 26.
2. **Rust** (instalado con [rustup](https://rustup.rs)), toolchain `stable-x86_64-pc-windows-msvc`.
3. **Visual Studio Build Tools** con la carga "Desarrollo para el escritorio con C++" (compilador MSVC y SDK de Windows).
4. **WebView2 Runtime** (ya viene con Windows 11 y con Edge).
5. Conexión a internet la primera vez: se bajan dependencias de npm y de Cargo, y, al generar instaladores, NSIS y WiX desde GitHub.

## Primeros pasos

Copia la carpeta del proyecto (sin `node_modules`, `dist` ni `src-tauri\target`, que se regeneran) y, dentro de ella:

```powershell
npm install
```

El proyecto todavía no está en un repositorio Git. Se recomienda crear uno y agregar un `.gitignore` con `node_modules/`, `dist/` y `src-tauri/target/`.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npx tauri dev` | Abre la app en modo desarrollo con recarga en caliente. |
| `npm run build` | Revisa los tipos (`tsc`) y compila la interfaz a `dist\`. |
| `npx tauri build --no-bundle` | Genera solo el ejecutable portable: `src-tauri\target\release\shhpass.exe`. |
| `npx tauri build` | Genera el ejecutable y los instaladores (NSIS y MSI). |
| `npm run i18n:check` | Verifica que todas las cadenas tengan traducción y que no sobren. |
| `cd src-tauri; cargo test` | Ejecuta las pruebas del núcleo Rust. |

Notas:

- La primera compilación de Rust es larga (descarga y compila todas las dependencias). Las siguientes tardan unos 8 minutos en release.
- No definas la variable de entorno `CARGO_TARGET_DIR` a otra carpeta: obliga a recompilar todo.
- En modo desarrollo, la app usa los mismos ajustes de `%APPDATA%\app.shhpass.desktop\` que la versión instalada.

## Generar una versión nueva

1. Sube el número de versión en tres archivos: `package.json`, `src-tauri\Cargo.toml` y `src-tauri\tauri.conf.json`.
2. Comprueba que todo está bien:
   ```powershell
   npm run build
   npm run i18n:check
   cd src-tauri; cargo test; cd ..
   ```
3. Genera los instaladores:
   ```powershell
   npx tauri build
   ```
4. Los archivos quedan en `src-tauri\target\release\bundle\`:
   - `nsis\ShhPass_<versión>_x64-setup.exe`
   - `msi\ShhPass_<versión>_x64_es-ES.msi`
   - `msi\ShhPass_<versión>_x64_en-US.msi`

No cambies `identifier` (`app.shhpass.desktop`) ni `productName` entre versiones, porque con eso Windows reconoce que es una actualización.

## Imágenes del instalador

Las imágenes del asistente de instalación (turquesa `#2DD4BF` a `#0D9488`, azul marino `#0F172A`) están en `src-tauri\installer\*.bmp` y se generan con:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\make-installer-art.ps1
```

Necesita Microsoft Edge instalado (dibuja HTML sin ventana). Los textos y botones del asistente los dibuja Windows y no se pueden recolorear.

## Estructura del proyecto

```
ShhPass/
├─ src/                    Interfaz (React + TypeScript)
│  ├─ components/          Tabla, barra lateral, pestañas, diálogos, menús
│  ├─ i18n/                Traducciones (es predeterminado, en/*.json)
│  ├─ store.ts             Estado global (zustand)
│  ├─ actions.ts           Acciones de la interfaz
│  ├─ api.ts               Llamadas al núcleo Rust
│  └─ themes.ts            Temas de color
├─ src-tauri/              Núcleo en Rust y empaquetado
│  ├─ src/
│  │  ├─ main.rs           Comandos de Tauri y arranque
│  │  ├─ vault.rs          Lectura/escritura de bóvedas .kdbx
│  │  ├─ io.rs             Importar y exportar CSV
│  │  ├─ conn_test.rs      Prueba de conexión a bases de datos
│  │  ├─ generator.rs      Generador de contraseñas
│  │  └─ settings.rs       Ajustes de la app
│  ├─ vendor/tiberius/     Copia modificada de tiberius (SQL Server, cambio de contraseña vencida)
│  ├─ installer/           Imágenes del instalador
│  ├─ icons/               Íconos de la app
│  ├─ capabilities/        Permisos de Tauri
│  └─ tauri.conf.json      Configuración de la app y de los instaladores
├─ public/                 Logo e ícono (SVG)
├─ scripts/                Utilidades de desarrollo y pruebas
└─ dist/                   Interfaz compilada (se genera, no se edita)
```

`src-tauri\vendor\tiberius` se enlaza desde `src-tauri\Cargo.toml` con `[patch.crates-io]`. No lo borres: sin él no funciona el cambio de contraseña vencida de SQL Server.

## Scripts de `scripts\`

| Script | Para qué sirve |
| --- | --- |
| `make-installer-art.ps1` | Genera las imágenes del instalador. |
| `i18n-check.mjs` | Revisión de traducciones (`npm run i18n:check`). |
| `i18n-loose.mjs` | Busca textos sin traducir en la interfaz. |
| `contrast.mjs` | Revisa el contraste (WCAG) de los temas. |
| `cdp.mjs` | Controla la app en desarrollo por el protocolo de depuración de WebView2, para pruebas manuales. |
| `dbtest-up.ps1`, `dbtest-down.ps1` | Levantan y apagan bases de datos de prueba con Docker. |
| `dbtest-mssql-expirada.ps1` | Crea un SQL Server con contraseña vencida para probar el cambio. |

Las pruebas con bases de datos necesitan Docker Desktop encendido.

## Agregar un idioma o texto nuevo

Los textos de la interfaz están escritos en español dentro del código y se traducen con `t("...")`. Las traducciones al inglés están en `src\i18n\en\*.json`. Después de agregar o cambiar textos, ejecuta `npm run i18n:check`.

## Seguridad y límites

- El instalador no está firmado con certificado de código.
- Las contraseñas descifradas viven en memoria mientras la bóveda está abierta. Bloquea la bóveda o usa el bloqueo automático.
- Haz copias de tus archivos `.kdbx`. Si guardas en una carpeta sincronizada (OneDrive, etc.), evita abrir la misma bóveda en dos equipos a la vez.

# AGENTS.md: guía para IA y colaboradores

Léelo completo antes de tocar código. Para instalar, compilar y generar instaladores, ver `README.md`. Este archivo explica cómo está armado el proyecto, las reglas que hay que respetar y las trampas conocidas.

## Qué es

ShhPass es un administrador de contraseñas de escritorio para Windows, compatible con KeePass (`.kdbx`, formato KDBX4). Usa Tauri 2 con un núcleo en Rust y una interfaz en React 19 + TypeScript. El usuario es hispanohablante y la interfaz está en español, con inglés como segundo idioma.

## Cómo trabajar con el usuario

- **Responde en español**, tono informal y directo.
- **Si el usuario solo hace una pregunta, no cambies nada.** Responde y pregunta antes de editar. Ya pasó que se cambió algo sin pedirlo y hubo que revertirlo.
- Si dudas, pregunta. No agregues funciones, refactors ni pruebas que no pidió.
- Antes de decir "listo", verifica el resultado real. Que un comando termine sin error no prueba que funcione.
- No ejecutes ni instales el instalador generado en la máquina del usuario. Registra la asociación `.kdbx` y puede quitársela a su KeePass.

## Mapa del código

### Interfaz (`src/`)

| Archivo | Rol |
| --- | --- |
| `api.ts` | Capa de llamadas al núcleo Rust (`invoke`), tipos compartidos (`Settings`, `EntryDto`, `VaultInfo`...) y `defaultSettings`. También convierte los códigos de error en textos. |
| `store.ts` | Estado global con zustand: bóvedas, bóveda activa, árboles de grupos, selección y cursor de la tabla, modales, avisos, etiquetas, íconos. Todo lo que cambia la pantalla pasa por `useStore`. |
| `actions.ts` | Acciones de usuario (abrir, guardar, bloquear, copiar, duplicar, importar...). Combina `api` y `store`. La lógica de la interfaz va aquí, no en los componentes. |
| `themes.ts` | Temas de color. El predeterminado es `shhpass`. |
| `i18n/` | Traducciones (ver "Traducciones"). |
| `components/Grid.tsx` | Tabla tipo hoja de cálculo: edición en la celda, columnas por grupo, atajos, menú contextual. Es el archivo más grande (~785 líneas). |
| `components/Sidebar.tsx`, `TabBar.tsx`, `VaultSwitcher.tsx`, `groupMenu.ts` | Navegación por barra lateral o por pestañas. `F9` alterna entre ambas. |
| `components/MenuBar.tsx`, `ContextMenu.tsx` | Menús y atajos. |
| `components/EntryModal.tsx`, `SettingsModal.tsx`, `GeneratorModal.tsx`, `DbPasswordModal.tsx`, `Modals.tsx`, `Notes.tsx`, `IconPicker.tsx`, `Logo.tsx`, `ui.tsx` | Diálogos y piezas comunes. |

`src\vault.rs` (vacío) es un resto sin uso. No pertenece a la interfaz y puede borrarse.

### Núcleo (`src-tauri/src/`)

| Archivo | Rol |
| --- | --- |
| `main.rs` | Estado de la app (`AppState`), todos los comandos `#[tauri::command]` y el arranque. También el temporizador que bloquea por inactividad. |
| `vault.rs` | Todo lo que lee o escribe la bóveda `.kdbx`: grupos, registros, columnas, etiquetas, íconos, conexión de cada registro. |
| `conn_test.rs` | Prueba de inicio de sesión en SQL Server, MySQL/MariaDB, PostgreSQL, MongoDB/DocumentDB y SAP HANA. También el cambio de contraseña vencida de SQL Server. |
| `io.rs` | Importar y exportar CSV. |
| `generator.rs` | Generador de contraseñas. |
| `settings.rs` | Carga y guarda `%APPDATA%\app.shhpass.desktop\settings.json`. |

### Flujo de una acción

`Componente` → `actions.ts` → `api.ts` (`invoke`) → comando en `main.rs` → función en `vault.rs` → resultado de vuelta al `store`.

Casi todos los comandos de bóveda usan `with_vault(&state, &id, |v| ...)`, que toma el bloqueo de la bóveda por el tiempo mínimo. Los identificadores de grupo y de registro viajan como texto (`parse_gid`, `parse_eid`).

### Para agregar un comando nuevo

1. Escribe la función en `vault.rs` (o el módulo que toque).
2. Crea el `#[tauri::command]` en `main.rs` y añádelo a `generate_handler![...]`.
3. Añade el tipo y la llamada en `api.ts`.
4. Usa la llamada desde `actions.ts`.
5. Si el comando debe estar permitido por Tauri, revisa `src-tauri/capabilities/default.json`.

## Reglas que no se rompen

### Seguridad de las contraseñas
- Las contraseñas no deben viajar a la interfaz si no hace falta. `copy_field` copia al portapapeles desde Rust, y `test_connection` lee la contraseña dentro de Rust. Solo `get_secrets` las entrega, cuando el usuario pide verlas o editarlas.
- La contraseña maestra y las nuevas se guardan en `Zeroizing<String>`. Mantén ese patrón.
- El portapapeles se borra solo después de `clipboardClearSec` segundos (12 por defecto, `0` = no borrar).
- Bloqueo manual, por inactividad (`lock_timeout_min`) y opcional al minimizar. Al bloquear, la bóveda se guarda antes si `autoSaveOnLock` está activo.
- Nunca imprimas contraseñas en registros, avisos ni mensajes de error.

### Guardado de la bóveda
- `save_vault` cifra una copia fuera del bloqueo principal para que editar siga fluido. `save_lock` evita dos guardados a la vez, y `rev` evita perder cambios hechos mientras se guarda. No lo conviertas en un guardado bloqueante.
- El archivo se escribe a un `.tmp` y luego se reemplaza con `rename`, para no dejar un `.kdbx` a medias.
- Solo se crea una copia `.bak` cuando se actualiza el formato de una bóveda vieja. No hay copia en cada guardado. Es una mejora pendiente.

### Traducciones
- Las claves son el texto en español: `t("Nuevo registro")`. Dentro de componentes usa `useTranslation()`. Fuera de ellos (acciones, avisos), importa `t` desde `src/i18n`.
- El español no tiene archivo. El inglés está en `src/i18n/en/*.json` (`app`, `backend`, `core`, `entry`, `grid`, `settings`, `views`).
- Para interpolar usa `t("{{n}} registros", { n })`. No uses `count` como variable (i18next la reserva para plurales).
- Para textos que se definen fuera de un `t(...)` y se traducen después, márcalos con el comentario `/* i18n */`.
- Después de agregar o cambiar un texto, ejecuta `npm run i18n:check`. Debe dar 0 faltantes y 0 sobrantes. `node scripts/i18n-loose.mjs` busca textos sin traducir (puede dar falsos positivos).

### Diseño y marca
- Colores de marca: turquesa `#2DD4BF` a `#0D9488`, azul marino `#0F172A`. El tema predeterminado es "ShhPass".
- El ícono es una burbuja de diálogo con cara: ojos mirando arriba a la izquierda, labios sellados con un ojo de cerradura y **sin cejas**. Está en `public\icon.svg` y `public\logo.svg`. No lo rediseñes sin que lo pida. El logo se adapta al modo oscuro.
- Revisa el contraste de un tema nuevo con `node scripts/contrast.mjs`.

### Dependencias
- `src-tauri\vendor\tiberius` es una copia modificada de `tiberius` (SQL Server) para poder cambiar contraseñas vencidas. Se enlaza con `[patch.crates-io]` en `src-tauri\Cargo.toml`. No la borres ni la reemplaces por la versión de crates.io.
- `keepass` 0.18 con la opción `save_kdbx4`.
- `[profile.dev.package."*"] opt-level = 3` está a propósito: sin eso, el cifrado y la lectura de la bóveda son muy lentos en desarrollo.

## Compilar y comprobar

```powershell
npm install
npm run build                  # tsc + vite
npm run i18n:check             # traducciones
cd src-tauri; cargo test       # núcleo Rust
npx tauri build --no-bundle    # solo shhpass.exe portable
npx tauri build                # exe + instaladores NSIS y MSI
```

- Estado en el último repaso: `cargo test` 18 pasadas y 2 ignoradas; `tsc` sin errores; `i18n:check` sin faltantes.
- La primera compilación de Rust es larga. Las siguientes en release tardan unos 8 minutos. **Ejecútalas en segundo plano** y revisa el resultado, no bloquees la terminal esperando.
- **No uses `CARGO_TARGET_DIR` en otra carpeta**: fuerza recompilar todo (21 minutos la última vez). Si está definida en tu entorno, quítala.
- Antes de entregar un cambio de interfaz, asegúrate de que `tsc` y `i18n:check` pasan.

## Probar la interfaz en vivo

Existe una técnica para controlar la app real en desarrollo, sin hacer clic a mano:

1. Crea un archivo de configuración temporal (por ejemplo `$env:TEMP\devcfg.json`) que ponga `additionalBrowserArgs` en `--remote-debugging-port=9222 ...` para la ventana de WebView2.
2. Arranca `npx tauri dev --config "$env:TEMP\devcfg.json"`.
3. Controla la ventana con `node scripts/cdp.mjs` (variable `CDP_PORT`; admite teclas con `KEY:<nombre>`).
4. En desarrollo, `window.__shh` expone acciones, store y api. Solo existe en modo DEV, no en la versión compilada.

**Aviso importante:** las instancias de prueba usan el `settings.json` **real** del usuario (`%APPDATA%\app.shhpass.desktop\`). Si cambias ajustes durante una prueba, déjalos como estaban. Estado esperado al cierre de la última sesión: modo de vista `sidebar`, `sidebarCollapsed` falso, idioma vacío (automático), tema `kiro`, y en "recientes" solo su bóveda real. Nunca guardes sobre su bóveda real en pruebas: crea una de prueba en una carpeta temporal.

### Bases de datos de prueba
`scripts\dbtest-up.ps1` y `dbtest-down.ps1` levantan y apagan contenedores Docker (SQL Server, MySQL, MariaDB, PostgreSQL, MongoDB) para probar "Probar conexión". `dbtest-mssql-expirada.ps1` crea un SQL Server con la contraseña vencida. Hace falta Docker Desktop encendido. Al terminar, apaga y borra los contenedores.

## Instaladores

- Configuración en `src-tauri\tauri.conf.json` (`bundle`). Objetivos: `nsis` y `msi`. Idiomas: español e inglés según el idioma de Windows.
- Las imágenes (`src-tauri\installer\*.bmp`) se regeneran con `scripts\make-installer-art.ps1`. Las dibuja Edge sin ventana y las baja a **BMP de 24 bits** (NSIS y WiX no aceptan otro formato). No lo ejecutes con `$ErrorActionPreference = "Stop"` envolviendo a Edge: Edge escribe errores inofensivos en stderr y abortaría el script.
- Para que Windows trate un instalador nuevo como actualización, no cambies `identifier` (`app.shhpass.desktop`) ni `productName`. Sube la versión en `package.json`, `src-tauri\Cargo.toml` y `tauri.conf.json`. El MSI solo actualiza si la versión es mayor.
- `fileAssociations` registra `.kdbx`. Es opcional y el usuario puede querer quitarlo.
- No hay firma de código, así que SmartScreen avisa.
- El instalador **nunca se ha probado instalándolo**. Falta verificar instalar, actualizar encima y desinstalar en una máquina limpia o virtual.

## Trampas conocidas de las herramientas

- Entorno: Windows 10/11, PowerShell 5. Usa `;` en lugar de `&&`. No uses la sintaxis `%TEMP%`: es `$env:TEMP`.
- Al editar `main.rs`, los saltos de línea pueden ser mixtos (CRLF y LF). Si un reemplazo de texto no encuentra una coincidencia que sí está, es por eso. Edita con coincidencias cortas de una sola línea.
- Los scripts de varias líneas dentro de un comando a veces se cortan en la primera línea. Mejor ponlos en un archivo `.ps1`.
- Al escribir archivos con tildes o la eñe, guárdalos en UTF-8 **sin BOM**.
- No escribas en `tauri.conf.json` la línea `$schema` con una URL remota si tu herramienta de escritura la rechaza.
- Si ejecutas varias herramientas en paralelo, no leas un archivo en el mismo lote que lo crea.

## Pendiente y mejoras sugeridas

1. Probar el instalador en una máquina limpia (ver arriba).
2. Copia `.bak` antes de cada guardado de la bóveda.
3. Crear un repositorio Git con `.gitignore` (`node_modules/`, `dist/`, `src-tauri/target/`). Hoy el proyecto **no está en Git**.
4. Actualización automática con `tauri-plugin-updater` (necesita llaves de firma y un lugar para publicar, por ejemplo GitHub Releases).
5. Firma de código, si se reparte a más personas.
6. Decidir si se conserva la asociación de archivos `.kdbx`.

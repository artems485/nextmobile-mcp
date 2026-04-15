# NextMobileMCP (local)

Локальная минимальная реализация MCP для Android/Nextmobile.

## Команды

- `npm run build` — проверка, что `build/cli.js` и `build/doctor-cli.js` существуют.
- `npm run doctor` — проверка `node` + `adb`.
- `npm run mcp` — запуск MCP сервера по stdio.

## UI Automation CLI

- `node build/cli.js ui-automation snapshot-ui --device-id emulator-5554 --output json`
- `node build/cli.js ui-automation tap --device-id emulator-5554 -x 120 -y 300 --output json`
- `node build/cli.js ui-automation type-text --device-id emulator-5554 --text "hello" --output json`

## Env

- `ADB_BINARY` — явный путь к adb (опционально)
- `NEXTMOBILE_DEVICE_ID` — дефолтный serial (опционально)
- `EXECUTOR` — используется как fallback device id

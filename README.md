# RailRuntime — Local server

The first RailRuntime application will let an operator create a railroad and manage its roster from a browser on the local network. It is still in planning. There is no installable build yet.

Start with one local application and persistent storage. Give each piece of equipment a stable identity independent of its name, road number or future RFID tag. The first workflow needs no radio, device gateway or cloud service.

The [server design](ARCHITECTURE.md) pairs Go and PostgreSQL with a React interface built using TypeScript and Vite. A dashboard, operations and economy can grow within this application. Future physical controls must handle stopping and communication loss independently of it.

[First demo](ROADMAP.md) · [System proposal](https://github.com/railruntime/architecture/blob/main/SYSTEM_CONTEXT.md) · [Contributing](https://github.com/railruntime/.github/blob/main/CONTRIBUTING.md)

Licensing awaits founder approval.

# Tracker de Fondeo

Aplicación web 24/7 en **USD** para controlar gastos operativos (compras de evaluaciones, resets, activaciones) y beneficios por retiros en cuentas de fondeo de futuros, alojada íntegramente en **Cloudflare Workers + D1**.

- **URL en producción:** https://fondeo-tracker.fexxall.workers.dev
- **Repositorio:** https://github.com/fexxall/Tracker

## Características

- **Dashboard:** KPIs de evaluaciones, cuentas live, funding ratio, gastos totales, ganancias totales, beneficio neto, gráfico de evolución del capital, mejor/peor día, promedio diario y desglose por empresa (con modo `Ocultar valores`).
- **Cuentas:** Gestión de cuentas en evaluación o live (`Activa`, `Suspendida`), acciones rápidas para registrar resets, activaciones a fondeada o retiros, y creación/edición de cuentas.
- **P&L:** Evolución mensual (ingresos, gastos y neto) y tabla de detalle mensual.
- **Empresas y Reglas:** Listado de empresas de fondeo (Lucid Trading, Tradeify, Apex Trader Funding, Topstep, MyFundedFutures, FTMO y altas personalizadas) con notas editables de condiciones y reglas de cuentas de futuros.
- **Gmail y Datos:** Generador integrado de **Google Apps Script** con soporte nativo para **Lucid Trading** (`support@lucidtrading.com` y `admin@lucidtrading.com`, además de la etiqueta opcional `Fondeo`):
  - `importLucidHistory()` para importar el histórico antiguo en orden cronológico (con deduplicación en D1).
  - `processFondeoEmails()` para sincronización automática 24/7 cada 10–15 minutos (`POST /api/webhook/emails/batch` con `X-Webhook-Token`).
  - Cruce automático de compras (`Order Processing`), asignación de `Account ID` (`Trading Account Ready`), paso a fondeada (`Funded Account Activation Complete`), suspensiones (`Your Funded Account Has Been Disabled`) y retiros netos (`Payout Sent!` emparejado con el `Account ID` de `Payout Approved`).
  - Importación y exportación CSV.

## Primer uso en producción

1. Abre https://fondeo-tracker.fexxall.workers.dev.
2. En la primera visita la base de datos no tiene usuario inicializado: crea tu usuario y contraseña privados directamente desde la pantalla inicial.
3. Si quieres automatizar el registro desde Gmail, entra en **Gmail & Datos**, copia el script de Google Apps Script ya preconfigurado con tu token de webhook y pégalo en [script.google.com](https://script.google.com) con un disparador por tiempo.

## Desarrollo local

```bash
npm install
npm run cf-typegen
npm run db:migrate:local
npm run dev
```

Otros comandos disponibles en `package.json`:

- `npm run build` — Compila TypeScript y genera el bundle de cliente y Worker en `dist/`.
- `npm run preview` — Previsualiza el build generado.
- `npx wrangler deploy` — Despliega Worker, migraciones/activos configurados en `wrangler.jsonc` (requiere sesión iniciada con `npx wrangler login`).

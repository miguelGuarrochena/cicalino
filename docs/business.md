# Cicalino — Contexto de negocio

## Qué es

Una web app que reemplaza los **avisadores / buzzers físicos** que usan los
locales gastronómicos para avisar al cliente que su pedido está listo para
retirar. En lugar de entregar un aparato físico, el local le da al cliente un
**QR**. El cliente lo escanea con la cámara del celular (sin instalar nada,
sin registrarse), cae en una página web liviana que espera el aviso, y recibe
una **notificación en el navegador** cuando el pedido está listo.

## Problema que resuelve

Los buzzers físicos tienen costo de compra, se rompen, se los llevan, hay que
cargarlos y tienen alcance limitado. Cicalino los reemplaza sin hardware: usa
el celular que el cliente ya tiene.

## Mercado

- **Principal: Argentina.** Cafeterías, panaderías, rotiserías, heladerías y
  en general cualquier local con retiro en mostrador.
- **Expansión futura posible: España.**

## Modelo de cobro

> **Ya no se venden planes ni hay prueba gratis.** El sitio público es una demo
> (`/demo`) y el servicio está cerrado (`src/lib/closed.ts`). Lo que sigue queda
> como referencia de cuando se vendía.

- **Módulos por sucursal:**
  - Solo pedidos: **$20.000** ARS / mes
  - Solo espera de mesa: **$10.000** ARS / mes
  - Pack (ambos): **$25.000** ARS / mes
- **Unidad de cobro:** la **organización (empresa)**. Paga `cupo × precio del pack contratado`.
- **Unidad operativa:** la **sucursal** (mostrador, pedidos / espera, personal).
- **Cobro actual (Cicalino → local):** contacto (email / WhatsApp). Sin
  pasarela de suscripción por ahora — evita comisiones y fricción de
  onboarding.
- **Gratis para el cliente final** de Cicalino (nunca paga ni se registra
  en la app).
- **Cobro en mesa (comensal → local):** Mercado Pago está implementado. El
  dueño conecta la cuenta del local con OAuth; las notificaciones llegan
  por webhook firmado. El panel no marca un pago como cobrado por la URL
  de retorno.

## Competencia (ya investigado)

No hay competencia directa que ofrezca esto como **herramienta standalone** en
Argentina:

- **TurnoYa / TurnoQR**: resuelven **fila / turnos**, que es un problema
  distinto (ordenar la espera, no avisar que un pedido puntual está listo).
- **Comandar / Whapido**: incluyen un aviso al cliente como **función menor**
  dentro de sistemas de gestión gastronómica completos y pesados. Cicalino, en
  cambio, es liviano, enfocado y sin fricción de instalación.

El diferencial de Cicalino: **una sola cosa, muy bien hecha**, sin apps, sin
hardware y sin obligar al local a migrar todo su sistema de gestión.

## Dominio

- **cicalino.ar** (ya registrado).

## Roles

- **Dueño (admin):** ve toda la empresa — sucursales, métricas globales y de
  sucursal.
- **Supervisor:** una sola sucursal — pedidos, personal y modo. Sin métricas
  globales.
- **Empleado:** PIN en el dispositivo compartido; solo pedidos.
- **Superadmin (Cicalino):** alta de organizaciones, cupo, cobros e
  impersonación.

## Roadmap (alto nivel)

1. **Hecho:** panel, cliente QR, auth Supabase, superadmin, demo, security SQL,
   Mercado Pago en mesa (OAuth + webhook).
2. Pulir métricas globales y experiencia push en iOS.
3. Evaluar expansión a España.
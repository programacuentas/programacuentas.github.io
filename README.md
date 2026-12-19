# Mis Cuentas

App web (PWA) para llevar las cuentas personales por quincena, pensada para iPhone.

- Quincenas según el día de pago real (cada 2 semanas, cada semana, dos veces al mes o mensual).
- Pagos de una sola vez o que se repiten (semanal, cada 2 semanas, mensual, dos veces al mes, anual), con fecha de fin o número de pagos.
- **Balanceo**: los pagos marcados como "divisibles" (renta, por ejemplo) se reparten entre la quincena donde vencen y las anteriores, para que siempre quede algo libre.
- Gastos adicionales, varias cuentas (banco, efectivo, tarjeta, ahorros) y transferencias entre ellas.
- Cambiar el monto u omitir un pago solo una vez (útil para la luz o el gas).
- **Categorías y subcategorías** (Casa, Comida, Transporte, Créditos, Suscripciones, Seguros, Salud…); los pagos se agrupan por categoría.
- **Calendario** mes a mes con las quincenas marcadas por color y lo que entra, vence o se gastó cada día.
- **Metas de ahorro**: cuánto necesitas y para cuándo; la app reparte lo que falta entre las quincenas que quedan.
- **Herramientas**: gastos por categoría, transporte (gasolina, galones, mantenimientos), créditos con calculadora de deuda y suscripciones.
- **Inicio**: saludo con tu nombre y tu emoji, resumen de la quincena y menú principal (mi quincena, próximas, anotar gasto, mis gastos, pagos, ahorros, calendario, cuentas).
- Menú lateral y perfil con tu nombre y un emoji a elección.
- **Próximas quincenas**: lo que recibes, lo que pagas y lo que te queda en cada una de las siguientes 6, y un resumen que sale al abrir la app cuando empieza una quincena nueva.
- **Tarjetas de crédito** con deuda, cupo, día de pago, aviso cuando se acerca el pago y botón para pagarla desde el banco.
- **Mi mes**: ingresos, pagos (con su estado), gastos y ahorro del mes, con sus quincenas.
- **Ingresos no seguros** (bonos, comisiones): se ven transparentes en cada quincena y solo suman cuando se marcan como recibidos, fecha por fecha.
- **Pausar** pagos o suscripciones (con fecha opcional para reactivar), **deshacer** cambios y reparto manual de pagos divididos (⚖️ Balancear carga).
- Monedas: USD, CAD, COP, MXN y EUR. Frecuencias: una vez, semanal, cada 2 semanas, dos veces al mes, mensual, cada 2 meses y anual.
- Funciona sin internet.

## Usuario, PIN y nube

- Cada persona entra con **su usuario y un PIN de 4 números** y ve sus cuentas desde cualquier celular.
- Los datos se guardan en **Firebase (Firestore)** del proyecto `programacuentas`. Las reglas solo dejan que cada usuario lea y cambie lo suyo.
- Para dejarle todo listo a alguien se crea una **invitación** (`?invitacion=código`) con sus datos; al abrirla, la persona elige su usuario y su PIN (o entra con uno que ya tenga), y la invitación se vacía.
- **Links de cambios**: una invitación cuyo `data` trae `{"ops": [...]}` (agregar/cambiar/quitar pagos, cuentas, metas, ajustes) se muestra como lista de cambios y se aplica sin tocar gastos ni movimientos.
- Se puede cambiar el PIN y cerrar sesión desde el perfil. Si se olvida el PIN no se puede recuperar desde la app.
- También se puede usar **sin usuario**: entonces todo queda solo en el celular (con **Ajustes → Exportar** para respaldos).
- La configuración de Firebase en `app.js` es pública por diseño; la seguridad está en las reglas de Firestore.

## Instalar en el iPhone

1. Abrir la página en **Safari**.
2. Botón **Compartir** → **Agregar a pantalla de inicio**.
3. Abrirla siempre desde ese ícono.

## Publicar gratis con GitHub Pages

En el repositorio: **Settings → Pages → Deploy from a branch → `main` / `(root)`**.
La app está publicada en **https://programacuentas.github.io/** (repositorio `programacuentas/programacuentas.github.io`).

Al cambiar `app.js` o `styles.css`, subir el número de versión en `index.html` (`?v=`) y en `sw.js` (`CACHE` y `FILES`) para que el celular reciba la actualización.

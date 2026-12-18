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
- Menú lateral y perfil con tu nombre.
- **Próximas quincenas**: lo que recibes, lo que pagas y lo que te queda en cada una de las siguientes 6, y un resumen que sale al abrir la app cuando empieza una quincena nueva.
- **Cargar desde Excel**: copia las filas de tu hoja y pégalas (o elige un .csv); la app reconoce las columnas y adivina la categoría por el nombre.
- Monedas: USD, CAD, COP, MXN y EUR. Frecuencias: una vez, semanal, cada 2 semanas, dos veces al mes, mensual, cada 2 meses y anual.
- Funciona sin internet.

## Privacidad

No hay servidor ni base de datos. Todo se guarda en el almacenamiento local del navegador del celular.
Para no perder nada: **Ajustes → Exportar** de vez en cuando (a Archivos / iCloud Drive) e **Importar** para recuperar.

## Instalar en el iPhone

1. Abrir la página en **Safari**.
2. Botón **Compartir** → **Agregar a pantalla de inicio**.
3. Abrirla siempre desde ese ícono.

## Publicar gratis con GitHub Pages

En el repositorio: **Settings → Pages → Deploy from a branch → `main` / `(root)`**.
La app está publicada en **https://programacuentas.github.io/** (repositorio `programacuentas/programacuentas.github.io`).

Al cambiar `app.js` o `styles.css`, subir el número de versión en `index.html` (`?v=`) y en `sw.js` (`CACHE` y `FILES`) para que el celular reciba la actualización.

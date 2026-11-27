# Dominio de Costeo de Recetas y Reglas de Negocio (Recipe Costing)

El contrato actual añade porciones explícitas, merma, costos adicionales, cotizaciones en vivo y snapshots históricos. Consulta la [guía de operación del restaurante](restaurant-operations.md#reglas-de-precios-y-costeo). Los campos por rendimiento físico de este documento se conservan por compatibilidad.

Este documento especifica formalmente el diseño, fórmulas matemáticas, reglas de selección de precios, conversiones de unidades y comportamiento del endpoint `GET /api/v1/recipes/[id]/cost`.

---

## 1. Visión y Objetivos

El cálculo del costo de un plato o receta culinaria requiere transformar las cantidades utilizadas en la cocina a las unidades de compra en las que los proveedores comercializan los insumos, multiplicar con precisión decimal exacta por el precio aplicable, y computar tanto el costo por lote (*batch cost*) como el costo por porción (*cost per serving*), sugiriendo precios de venta acordes a un margen objetivo.

---

## 2. Fórmulas Financieras y Matemáticas

### 2.1 Aritmética Decimal Exacta
Para erradicar los desbordamientos de coma flotante de IEEE-754 en JavaScript (p. ej. `0.1 * 0.2 = 0.020000000000000004`), el motor de costeo utiliza `Prisma.Decimal` (respaldado por la especificación de precisión arbitraria).
- Cantidades e importes de insumos se formatean a 4 decimales: `NUMERIC(14, 4)`.
- Precios de venta al público y margen porcentual se formatean a 2 decimales: `NUMERIC(14, 2)`.

### 2.2 Costo de Línea de Insumo
Para cada ingrediente $i$ en la receta:
$$\text{Cantidad Convertida}_i = \text{convertQuantity}(\text{Cantidad Receta}_i, \text{Unidad Receta}_i, \text{Unidad Compra}_i)$$
$$\text{Costo Línea}_i = \text{Cantidad Convertida}_i \times \text{Precio Unitario de Compra}_i$$

### 2.3 Costo Total y Costo por Ración
$$\text{Costo Total} = \sum_{i=1}^{n} \text{Costo Línea}_i$$
$$\text{Costo por Ración} = \frac{\text{Costo Total}}{\text{Rendimiento (yieldQuantity)}}$$

### 2.4 Margen Bruto Objetivo y Precio de Venta Sugerido
- Sea $m$ el margen bruto objetivo, donde $0 \le m < 1$ (ej. $0.35$ para un $35\%$ de margen).
- **Precio de Venta Sugerido ($P$):**
  $$P = \frac{\text{Costo Total}}{1 - m}$$
  $$\text{Precio Sugerido por Ración} = \frac{\text{Costo por Ración}}{1 - m}$$

### 2.5 Margen Bruto Real Efectivo
Dado un precio de venta propuesto o real $P > 0$:
$$\text{Margen Real} = \frac{P - \text{Costo Total}}{P}$$
$$\text{Porcentaje de Margen} = \text{Margen Real} \times 100\%$$

---

## 3. Conversión Canónica de Unidades

Implementado en `src/server/features/units/unit-conversion.ts`.

### 3.1 Unidades Soportadas y Factores de Base
- **Dimensión Masa (`MASS`):** Base kilogramo (`kg`).
  - `kg`, `kilo`, `kilogram`: $1$
  - `g`, `gram`, `gr`: $0.001$
  - `mg`, `milligram`: $0.000001$
  - `lb`, `pound`: $0.45359237$
  - `oz`, `ounce`: $0.028349523125$
- **Dimensión Volumen (`VOLUME`):** Base litro (`l`).
  - `l`, `liter`, `lt`: $1$
  - `ml`, `milliliter`, `cc`: $0.001$
  - `cl`, `centiliter`: $0.01$
  - `dl`, `deciliter`: $0.1$
  - `gal`, `gallon`: $3.785411784$
  - `fl oz`, `floz`: $0.0295735295625$
- **Dimensión Conteo (`COUNT`):** Base unidad (`unit` / `ud`).
  - `ud`, `unit`, `ea`, `piece`: $1$
  - `docena`, `dozen`, `doz`: $12$

### 3.2 Reglas de Validación
1. **Identidad:** Si el ID de unidad es exactamente el mismo, el factor es $1$.
2. **Incompatibilidad Dimensional:** Se rechaza de forma estricta intentar convertir entre dimensiones distintas (p. ej. `MASS` $\rightarrow$ `VOLUME` o `MASS` $\rightarrow$ `COUNT`) con código `INCOMPATIBLE_UNITS`.
3. **Tipo `OTHER`:** Unidades con tipo `OTHER` no tienen conversión automática y retornan `UNAVAILABLE_CONVERSION`.
4. **Unidades No Reconocidas:** Unidades creadas por el usuario con abreviaturas fuera del estándar canónico retornan `UNAVAILABLE_CONVERSION`.

---

## 4. Selección de Precios de Proveedor y Políticas

### 4.1 Políticas de Costeo
1. `SUPPLIER_OFFER` (Por defecto):
   - Utiliza las cotizaciones vigentes del catálogo `supplier_ingredients`.
2. `LATEST_CONFIRMED_PURCHASE`:
   - Utiliza exclusivamente el precio unitario pactado en el albarán confirmado más reciente (`purchases.status = 'CONFIRMED'`).

### 4.2 Reglas Antisesgo y Manejo de Ambigüedad
- **Prohibición de auto-selección por precio:** El sistema jamás escoge arbitrariamente la cotización más barata.
- **Asignación Explícita:** Si la consulta envía `supplierOverrides` (ej. `{"<ing-id>": "<supplier-id>"}`), se utiliza la oferta de dicho proveedor.
- **Detección de Oferta Única:** Si existe exactamente un proveedor activo cotizando el insumo, se utiliza su precio informando claramente su fuente.
- **Detección de Ambigüedad:** Si existen múltiples cotizaciones de distintos proveedores y no se especificó un override, la línea se reporta con `hasPrice: false` y `unavailableReason: "AMBIGUOUS_SUPPLIER_OFFERS"`.
- **Insumo Sin Cotización:** Se reporta con `hasPrice: false` y `unavailableReason: "MISSING_PRICE"`.

### 4.3 Control Estricto de Moneda
- Todas las ofertas y compras conservan su código ISO (`currency_code`).
- Si los insumos de una receta provienen de proveedores con monedas distintas (p. ej. un insumo en USD y otro en COP), el cálculo de total se bloquea con `CURRENCY_MISMATCH`. No se aplican conversiones de divisas automáticas.

---

## 5. Contrato de API: `GET /api/v1/recipes/[id]/cost`

### Parámetros de Consulta (Query Params)
- `policy`: `SUPPLIER_OFFER` (default) o `LATEST_CONFIRMED_PURCHASE`.
- `targetMargin`: Número decimal entre 0 y 0.9999 (ej. `0.35` para 35%).
- `sellingPrice`: Número positivo (ej. `25000`).
- `supplierOverrides`: JSON string opcional mapeando `{ [ingredientId]: supplierId }`.

### Ejemplo de Respuesta Exitosa (`200 OK`)
```json
{
  "data": {
    "recipeId": "488fb23d-c052-474c-85ea-2ee6bf3b934b",
    "recipeName": "Arroz con Pollo",
    "yieldQuantity": "4",
    "yieldUnit": {
      "id": "2ba37ebf-3610-410a-939e-223aa9e1c26b",
      "name": "Porción",
      "abbreviation": "porc"
    },
    "policy": "SUPPLIER_OFFER",
    "currencyCode": "COP",
    "isComplete": true,
    "totalCost": "18000.0000",
    "costPerServing": "4500.0000",
    "suggestedSellingPrice": {
      "targetMargin": "0.3500",
      "suggestedPrice": "27692.31",
      "suggestedPricePerServing": "6923.08"
    },
    "actualGrossMargin": {
      "sellingPrice": "30000.00",
      "margin": "0.4000",
      "percentage": "40.00%"
    },
    "ingredients": [
      {
        "recipeIngredientId": "50e4b856-fc59-4bf9-9c59-d6e0a97cce04",
        "ingredientId": "1a3371f8-e9f0-48ee-a2b8-93666f7f6f14",
        "ingredientName": "Arroz Blanco",
        "recipeQuantity": "500",
        "recipeUnit": {
          "id": "e0b6df4f-7f72-464a-89a1-c88c7fbe8b5a",
          "name": "Gramo",
          "abbreviation": "g",
          "measurementType": "MASS"
        },
        "hasPrice": true,
        "convertedQuantity": "0.5",
        "subtotalCost": "2000.0000",
        "priceSource": {
          "type": "SUPPLIER_OFFER",
          "supplierId": "ca771cb9-106e-41a0-ba09-245c71d60723",
          "supplierName": "Distribuidora Granos",
          "offerId": "2496a75f-efc0-4202-b25b-a25e1bc88a50",
          "supplierProductCode": "ARR-01",
          "unitPrice": "4000.0000",
          "currencyCode": "COP",
          "purchaseUnit": {
            "id": "6735237c-d6c5-412f-9271-6c2ff47e0a29",
            "name": "Kilogramo",
            "abbreviation": "kg",
            "measurementType": "MASS"
          }
        }
      }
    ]
  }
}
```


import type { TableColumn } from "../ui/table";

export interface ParamSpec {
  name: string;
  description: string;
  required?: boolean;
}

export interface FlagSpec {
  flag: string;
  target: "query" | "body" | "header";
  key: string;
  type: "string" | "number" | "boolean" | "json";
  description: string;
  required?: boolean;
}

export interface ActionSpec {
  name: string;
  aliases?: string[];
  summary: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  paginated?: boolean;
  requiresCartToken?: boolean;
  confirmMessage?: string;
  params?: ParamSpec[];
  flags?: FlagSpec[];
  columns?: TableColumn[];
  examples?: string[];
}

export interface ResourceSpec {
  name: string;
  aliases?: string[];
  summary: string;
  actions: ActionSpec[];
}

const PAGINATION_FLAGS: FlagSpec[] = [
  { flag: "limit", target: "query", key: "limit", type: "number", description: "Max records per page (1–100)" },
  { flag: "starting-after", target: "query", key: "starting_after", type: "string", description: "Cursor ID from previous page" },
];

export const RESOURCE_CATALOG: ResourceSpec[] = [
  {
    name: "orders",
    aliases: ["order", "ord"],
    summary: "Manage customer orders, line items, payments, and deliveries",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List customer orders",
        method: "GET",
        path: "/orders",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "search", target: "query", key: "search", type: "string", description: "Search by number, customer, or notes" },
          { flag: "status", target: "query", key: "status", type: "string", description: "Filter by status (draft|quote|confirmed|fulfilled|cancelled)" },
          { flag: "customer-id", target: "query", key: "customer_id", type: "string", description: "Filter by customer UUID" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "status", header: "STATUS" },
          { key: "order_date", header: "DATE" },
          { key: "total_amount", header: "TOTAL", align: "right" },
          { key: "amount_paid", header: "PAID", align: "right" },
          { key: "id", header: "ID" },
        ],
        examples: [
          "consolidate orders list --status confirmed --limit 20",
          "consolidate orders list --all --json",
        ],
      },
      {
        name: "get",
        summary: "Retrieve an order by number",
        method: "GET",
        path: "/orders/:id",
        params: [{ name: "id", description: "Order number (e.g. 1042)", required: true }],
        examples: ["consolidate orders get 1042"],
      },
      {
        name: "create",
        summary: "Create a new draft order",
        method: "POST",
        path: "/orders",
        flags: [
          { flag: "customer-id", target: "body", key: "customer_id", type: "string", description: "Customer UUID", required: true },
          { flag: "order-date", target: "body", key: "order_date", type: "string", description: "Order date (YYYY-MM-DD)", required: true },
          { flag: "pricing-mode", target: "body", key: "pricing_mode", type: "string", description: "Pricing mode (itemized|flat_rate)" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Customer-facing notes" },
        ],
        examples: ["consolidate orders create --customer-id <uuid> --order-date 2026-12-10"],
      },
      {
        name: "update",
        summary: "Update an order",
        method: "PATCH",
        path: "/orders/:id",
        params: [{ name: "id", description: "Order number", required: true }],
        flags: [
          { flag: "order-date", target: "body", key: "order_date", type: "string", description: "Updated order date" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Updated notes" },
          { flag: "discount-amount", target: "body", key: "discount_amount", type: "string", description: "Decimal discount amount" },
          { flag: "shipping-cost", target: "body", key: "shipping_cost", type: "string", description: "Decimal shipping cost" },
        ],
      },
      {
        name: "confirm",
        summary: "Confirm an order (commits stock & posts revenue)",
        method: "POST",
        path: "/orders/:id/confirm",
        params: [{ name: "id", description: "Order UUID", required: true }],
      },
      {
        name: "cancel",
        summary: "Cancel an unfulfilled, unpaid order",
        method: "POST",
        path: "/orders/:id/cancel",
        confirmMessage: "Cancel this order?",
        params: [{ name: "id", description: "Order UUID", required: true }],
      },
      {
        name: "add-line-item",
        summary: "Add a line item to an order",
        method: "POST",
        path: "/orders/:id/line-items",
        params: [{ name: "id", description: "Order UUID", required: true }],
        flags: [
          { flag: "variant-id", target: "body", key: "variant_id", type: "string", description: "Product variant UUID" },
          { flag: "description", target: "body", key: "description", type: "string", description: "Line item description", required: true },
          { flag: "sku", target: "body", key: "sku", type: "string", description: "SKU code" },
          { flag: "quantity", target: "body", key: "quantity", type: "number", description: "Quantity", required: true },
          { flag: "unit-price", target: "body", key: "unit_price", type: "string", description: "Decimal unit price", required: true },
        ],
      },
      {
        name: "update-line-item",
        summary: "Update a line item on an order",
        method: "PATCH",
        path: "/orders/:id/line-items/:lineItemId",
        params: [
          { name: "id", description: "Order UUID", required: true },
          { name: "lineItemId", description: "Line item UUID", required: true },
        ],
        flags: [
          { flag: "description", target: "body", key: "description", type: "string", description: "Updated description" },
          { flag: "quantity", target: "body", key: "quantity", type: "number", description: "Updated quantity" },
          { flag: "unit-price", target: "body", key: "unit_price", type: "string", description: "Updated decimal unit price" },
        ],
      },
      {
        name: "remove-line-item",
        summary: "Remove a line item from an order",
        method: "DELETE",
        path: "/orders/:id/line-items/:lineItemId",
        confirmMessage: "Remove this line item?",
        params: [
          { name: "id", description: "Order UUID", required: true },
          { name: "lineItemId", description: "Line item UUID", required: true },
        ],
      },
      {
        name: "record-payment",
        summary: "Record a manual payment against an order",
        method: "POST",
        path: "/orders/:id/payments",
        params: [{ name: "id", description: "Order UUID", required: true }],
        flags: [
          { flag: "amount", target: "body", key: "amount", type: "string", description: "Decimal payment amount", required: true },
          { flag: "payment-date", target: "body", key: "payment_date", type: "string", description: "Payment date (YYYY-MM-DD)", required: true },
          { flag: "payment-method", target: "body", key: "payment_method", type: "string", description: "cash|check|bank_transfer|card|other", required: true },
          { flag: "reference-number", target: "body", key: "reference_number", type: "string", description: "External reference" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Internal notes" },
        ],
      },
      {
        name: "payment-intent",
        summary: "Create a Stripe PaymentIntent for an order",
        method: "POST",
        path: "/orders/:id/payment-intents",
        params: [{ name: "id", description: "Order UUID", required: true }],
        flags: [
          { flag: "amount", target: "body", key: "amount", type: "number", description: "Amount in major units", required: true },
          { flag: "payment-method-id", target: "body", key: "payment_method_id", type: "string", description: "Saved Stripe payment method ID" },
          { flag: "save-card", target: "body", key: "save_card", type: "boolean", description: "Save card for off-session use" },
        ],
      },
      {
        name: "payment-methods",
        summary: "List saved Stripe payment methods for an order's customer",
        method: "GET",
        path: "/orders/:id/payment-methods",
        params: [{ name: "id", description: "Order UUID", required: true }],
      },
      {
        name: "deliveries",
        summary: "List deliveries for an order",
        method: "GET",
        path: "/orders/:id/deliveries",
        params: [{ name: "id", description: "Order UUID", required: true }],
      },
      {
        name: "create-delivery",
        summary: "Schedule a pickup, delivery, or shipment for an order",
        method: "POST",
        path: "/orders/:id/deliveries",
        params: [{ name: "id", description: "Order UUID", required: true }],
        flags: [
          { flag: "type", target: "body", key: "type", type: "string", description: "pickup|delivery|shipment", required: true },
          { flag: "recipient-name", target: "body", key: "recipient_name", type: "string", description: "Recipient name" },
          { flag: "address1", target: "body", key: "address1", type: "string", description: "Street address" },
          { flag: "city", target: "body", key: "city", type: "string", description: "City" },
          { flag: "province", target: "body", key: "province", type: "string", description: "State/province" },
          { flag: "zip", target: "body", key: "zip", type: "string", description: "Postal code" },
          { flag: "country", target: "body", key: "country", type: "string", description: "ISO country code" },
        ],
      },
    ],
  },
  {
    name: "customers",
    aliases: ["customer", "cus"],
    summary: "Manage customer directory records",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List customers",
        method: "GET",
        path: "/customers",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "search", target: "query", key: "search", type: "string", description: "Search by name, email, or company" },
          { flag: "status", target: "query", key: "status", type: "string", description: "active|inactive" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "first_name", header: "FIRST NAME" },
          { key: "last_name", header: "LAST NAME" },
          { key: "email", header: "EMAIL" },
          { key: "company", header: "COMPANY" },
          { key: "status", header: "STATUS" },
        ],
        examples: ["consolidate customers list --search acme"],
      },
      {
        name: "get",
        summary: "Retrieve a customer by number",
        method: "GET",
        path: "/customers/:id",
        params: [{ name: "id", description: "Customer number", required: true }],
      },
      {
        name: "create",
        summary: "Create a customer",
        method: "POST",
        path: "/customers",
        flags: [
          { flag: "first-name", target: "body", key: "first_name", type: "string", description: "First name", required: true },
          { flag: "last-name", target: "body", key: "last_name", type: "string", description: "Last name" },
          { flag: "email", target: "body", key: "email", type: "string", description: "Email address" },
          { flag: "phone", target: "body", key: "phone", type: "string", description: "Phone number" },
          { flag: "company", target: "body", key: "company", type: "string", description: "Company name" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Notes" },
        ],
        examples: ['consolidate customers create --first-name Maya --last-name Lin --email maya@studio.co'],
      },
      {
        name: "update",
        summary: "Update a customer",
        method: "PATCH",
        path: "/customers/:id",
        params: [{ name: "id", description: "Customer number", required: true }],
        flags: [
          { flag: "first-name", target: "body", key: "first_name", type: "string", description: "First name" },
          { flag: "last-name", target: "body", key: "last_name", type: "string", description: "Last name" },
          { flag: "email", target: "body", key: "email", type: "string", description: "Email address" },
          { flag: "phone", target: "body", key: "phone", type: "string", description: "Phone number" },
          { flag: "company", target: "body", key: "company", type: "string", description: "Company name" },
          { flag: "status", target: "body", key: "status", type: "string", description: "active|inactive" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Notes" },
        ],
      },
    ],
  },
  {
    name: "products",
    aliases: ["product", "prd"],
    summary: "Manage catalog products and variants",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List catalog products",
        method: "GET",
        path: "/products",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "search", target: "query", key: "search", type: "string", description: "Search by title, SKU, or description" },
          { flag: "status", target: "query", key: "status", type: "string", description: "active|draft|archived" },
          { flag: "category-id", target: "query", key: "category_id", type: "string", description: "Filter by category UUID" },
        ],
        columns: [
          { key: "title", header: "TITLE", maxWidth: 32 },
          { key: "status", header: "STATUS" },
          { key: "variants", header: "VARIANTS" },
          { key: "tags", header: "TAGS", maxWidth: 24 },
          { key: "id", header: "ID" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a product by UUID",
        method: "GET",
        path: "/products/:id",
        params: [{ name: "id", description: "Product UUID", required: true }],
      },
      {
        name: "create",
        summary: "Create a product",
        method: "POST",
        path: "/products",
        flags: [
          { flag: "title", target: "body", key: "title", type: "string", description: "Product title", required: true },
          { flag: "description", target: "body", key: "description", type: "string", description: "Description" },
          { flag: "status", target: "body", key: "status", type: "string", description: "active|draft|archived" },
          { flag: "price", target: "body", key: "price", type: "string", description: "Decimal price" },
          { flag: "sku", target: "body", key: "sku", type: "string", description: "SKU" },
        ],
      },
      {
        name: "update",
        summary: "Update a product",
        method: "PATCH",
        path: "/products/:id",
        params: [{ name: "id", description: "Product UUID", required: true }],
        flags: [
          { flag: "title", target: "body", key: "title", type: "string", description: "Updated title" },
          { flag: "description", target: "body", key: "description", type: "string", description: "Updated description" },
          { flag: "status", target: "body", key: "status", type: "string", description: "active|draft|archived" },
        ],
      },
    ],
  },
  {
    name: "inventory",
    aliases: ["inv"],
    summary: "Inspect stock levels and record inventory adjustments",
    actions: [
      {
        name: "levels",
        aliases: ["list", "ls"],
        summary: "List inventory levels across locations",
        method: "GET",
        path: "/inventory/levels",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "location-id", target: "query", key: "location_id", type: "string", description: "Filter by location UUID" },
          { flag: "variant-id", target: "query", key: "variant_id", type: "string", description: "Filter by variant UUID" },
        ],
        columns: [
          { key: "variant_id", header: "VARIANT" },
          { key: "location_id", header: "LOCATION" },
          { key: "on_hand", header: "ON HAND", align: "right" },
          { key: "committed", header: "COMMITTED", align: "right" },
          { key: "available", header: "AVAILABLE", align: "right" },
          { key: "reorder_point", header: "REORDER", align: "right" },
        ],
      },
      {
        name: "adjust",
        summary: "Record an inventory adjustment",
        method: "POST",
        path: "/inventory/adjustments",
        flags: [
          { flag: "variant-id", target: "body", key: "variant_id", type: "string", description: "Variant UUID", required: true },
          { flag: "location-id", target: "body", key: "location_id", type: "string", description: "Location UUID", required: true },
          { flag: "quantity-change", target: "body", key: "quantity_change", type: "number", description: "Signed delta (e.g. 10 or -2)", required: true },
          { flag: "reason", target: "body", key: "reason", type: "string", description: "Adjustment reason", required: true },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Optional notes" },
        ],
      },
    ],
  },
  {
    name: "locations",
    aliases: ["location", "loc"],
    summary: "Manage warehouses and store locations",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List locations",
        method: "GET",
        path: "/locations",
        paginated: true,
        flags: [...PAGINATION_FLAGS],
        columns: [
          { key: "name", header: "NAME" },
          { key: "city", header: "CITY" },
          { key: "province", header: "STATE" },
          { key: "is_active", header: "ACTIVE" },
          { key: "is_default", header: "DEFAULT" },
          { key: "id", header: "ID" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a location by UUID",
        method: "GET",
        path: "/locations/:id",
        params: [{ name: "id", description: "Location UUID", required: true }],
      },
      {
        name: "create",
        summary: "Create a location",
        method: "POST",
        path: "/locations",
        flags: [
          { flag: "name", target: "body", key: "name", type: "string", description: "Location name", required: true },
          { flag: "address1", target: "body", key: "address1", type: "string", description: "Street address" },
          { flag: "city", target: "body", key: "city", type: "string", description: "City" },
          { flag: "province", target: "body", key: "province", type: "string", description: "State/province" },
          { flag: "zip", target: "body", key: "zip", type: "string", description: "Postal code" },
          { flag: "country", target: "body", key: "country", type: "string", description: "Country code" },
        ],
      },
      {
        name: "update",
        summary: "Update a location",
        method: "PATCH",
        path: "/locations/:id",
        params: [{ name: "id", description: "Location UUID", required: true }],
        flags: [
          { flag: "name", target: "body", key: "name", type: "string", description: "Updated name" },
          { flag: "is-active", target: "body", key: "is_active", type: "boolean", description: "Active flag" },
        ],
      },
    ],
  },
  {
    name: "vendors",
    aliases: ["vendor"],
    summary: "Manage supplier/vendor directory records",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List vendors",
        method: "GET",
        path: "/vendors",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "search", target: "query", key: "search", type: "string", description: "Search by name or code" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "name", header: "NAME" },
          { key: "code", header: "CODE" },
          { key: "email", header: "EMAIL" },
          { key: "payment_terms", header: "TERMS" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a vendor by number",
        method: "GET",
        path: "/vendors/:id",
        params: [{ name: "id", description: "Vendor number", required: true }],
      },
      {
        name: "create",
        summary: "Create a vendor",
        method: "POST",
        path: "/vendors",
        flags: [
          { flag: "name", target: "body", key: "name", type: "string", description: "Vendor name", required: true },
          { flag: "code", target: "body", key: "code", type: "string", description: "Short supplier code" },
          { flag: "email", target: "body", key: "email", type: "string", description: "Email" },
          { flag: "phone", target: "body", key: "phone", type: "string", description: "Phone" },
          { flag: "payment-terms", target: "body", key: "payment_terms", type: "string", description: "e.g. Net 30" },
        ],
      },
      {
        name: "update",
        summary: "Update a vendor",
        method: "PATCH",
        path: "/vendors/:id",
        params: [{ name: "id", description: "Vendor number", required: true }],
        flags: [
          { flag: "name", target: "body", key: "name", type: "string", description: "Updated name" },
          { flag: "email", target: "body", key: "email", type: "string", description: "Updated email" },
          { flag: "payment-terms", target: "body", key: "payment_terms", type: "string", description: "Updated payment terms" },
        ],
      },
    ],
  },
  {
    name: "purchase-orders",
    aliases: ["po", "pos"],
    summary: "Manage supplier purchase orders",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List purchase orders",
        method: "GET",
        path: "/purchase-orders",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "status", target: "query", key: "status", type: "string", description: "Filter by status" },
          { flag: "vendor-id", target: "query", key: "vendor_id", type: "string", description: "Filter by vendor UUID" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "status", header: "STATUS" },
          { key: "order_date", header: "ORDER DATE" },
          { key: "expected_date", header: "EXPECTED" },
          { key: "total_amount", header: "TOTAL", align: "right" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a purchase order by number",
        method: "GET",
        path: "/purchase-orders/:id",
        params: [{ name: "id", description: "Purchase order number", required: true }],
      },
      {
        name: "create",
        summary: "Create a purchase order",
        method: "POST",
        path: "/purchase-orders",
        flags: [
          { flag: "vendor-id", target: "body", key: "vendor_id", type: "string", description: "Vendor UUID", required: true },
          { flag: "order-date", target: "body", key: "order_date", type: "string", description: "Order date (YYYY-MM-DD)", required: true },
          { flag: "expected-date", target: "body", key: "expected_date", type: "string", description: "Expected date (YYYY-MM-DD)" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Notes" },
        ],
      },
      {
        name: "update",
        summary: "Update a purchase order",
        method: "PATCH",
        path: "/purchase-orders/:id",
        params: [{ name: "id", description: "Purchase order number", required: true }],
        flags: [
          { flag: "expected-date", target: "body", key: "expected_date", type: "string", description: "Expected date" },
          { flag: "notes", target: "body", key: "notes", type: "string", description: "Notes" },
        ],
      },
    ],
  },
  {
    name: "bills",
    aliases: ["bill"],
    summary: "Manage accounts payable vendor bills",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List vendor bills",
        method: "GET",
        path: "/bills",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "status", target: "query", key: "status", type: "string", description: "draft|open|partially_paid|paid|void" },
          { flag: "vendor-id", target: "query", key: "vendor_id", type: "string", description: "Filter by vendor UUID" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "status", header: "STATUS" },
          { key: "bill_date", header: "BILL DATE" },
          { key: "due_date", header: "DUE DATE" },
          { key: "total_amount", header: "TOTAL", align: "right" },
          { key: "amount_paid", header: "PAID", align: "right" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a vendor bill by number",
        method: "GET",
        path: "/bills/:id",
        params: [{ name: "id", description: "Bill number", required: true }],
      },
      {
        name: "create",
        summary: "Create a vendor bill",
        method: "POST",
        path: "/bills",
        flags: [
          { flag: "vendor-id", target: "body", key: "vendor_id", type: "string", description: "Vendor UUID", required: true },
          { flag: "bill-date", target: "body", key: "bill_date", type: "string", description: "Bill date (YYYY-MM-DD)", required: true },
          { flag: "due-date", target: "body", key: "due_date", type: "string", description: "Due date (YYYY-MM-DD)", required: true },
          { flag: "vendor-invoice-number", target: "body", key: "vendor_invoice_number", type: "string", description: "Supplier invoice reference" },
        ],
      },
    ],
  },
  {
    name: "invoices",
    aliases: ["invoice"],
    summary: "Manage accounts receivable customer invoices",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List customer invoices",
        method: "GET",
        path: "/invoices",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "status", target: "query", key: "status", type: "string", description: "draft|sent|partially_paid|paid|overdue|void" },
          { flag: "customer-id", target: "query", key: "customer_id", type: "string", description: "Filter by customer UUID" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "status", header: "STATUS" },
          { key: "invoice_date", header: "INVOICE DATE" },
          { key: "due_date", header: "DUE DATE" },
          { key: "total_amount", header: "TOTAL", align: "right" },
          { key: "amount_paid", header: "PAID", align: "right" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a customer invoice by number",
        method: "GET",
        path: "/invoices/:id",
        params: [{ name: "id", description: "Invoice number", required: true }],
      },
      {
        name: "create",
        summary: "Create a customer invoice",
        method: "POST",
        path: "/invoices",
        flags: [
          { flag: "customer-id", target: "body", key: "customer_id", type: "string", description: "Customer UUID", required: true },
          { flag: "invoice-date", target: "body", key: "invoice_date", type: "string", description: "Invoice date (YYYY-MM-DD)", required: true },
          { flag: "due-date", target: "body", key: "due_date", type: "string", description: "Due date (YYYY-MM-DD)", required: true },
        ],
      },
    ],
  },
  {
    name: "employees",
    aliases: ["employee", "emp"],
    summary: "Inspect team and employee records",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List employees",
        method: "GET",
        path: "/employees",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "status", target: "query", key: "status", type: "string", description: "active|inactive|terminated" },
        ],
        columns: [
          { key: "number", header: "#", align: "right" },
          { key: "first_name", header: "FIRST NAME" },
          { key: "last_name", header: "LAST NAME" },
          { key: "email", header: "EMAIL" },
          { key: "employment_type", header: "TYPE" },
          { key: "status", header: "STATUS" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve an employee by number",
        method: "GET",
        path: "/employees/:id",
        params: [{ name: "id", description: "Employee number", required: true }],
      },
    ],
  },
  {
    name: "delivery-methods",
    aliases: ["dm"],
    summary: "Manage pickup, local delivery, and shipping methods",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List delivery methods",
        method: "GET",
        path: "/delivery-methods",
        columns: [
          { key: "name", header: "NAME" },
          { key: "type", header: "TYPE" },
          { key: "price", header: "PRICE", align: "right" },
          { key: "is_active", header: "ACTIVE" },
          { key: "id", header: "ID" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a delivery method by UUID",
        method: "GET",
        path: "/delivery-methods/:id",
        params: [{ name: "id", description: "Delivery method UUID", required: true }],
      },
      {
        name: "create",
        summary: "Create a delivery method",
        method: "POST",
        path: "/delivery-methods",
        flags: [
          { flag: "name", target: "body", key: "name", type: "string", description: "Method name", required: true },
          { flag: "type", target: "body", key: "type", type: "string", description: "pickup|delivery|shipment", required: true },
          { flag: "price", target: "body", key: "price", type: "string", description: "Decimal price", required: true },
          { flag: "description", target: "body", key: "description", type: "string", description: "Description" },
        ],
      },
      {
        name: "update",
        summary: "Update a delivery method",
        method: "PATCH",
        path: "/delivery-methods/:id",
        params: [{ name: "id", description: "Delivery method UUID", required: true }],
        flags: [
          { flag: "name", target: "body", key: "name", type: "string", description: "Updated name" },
          { flag: "price", target: "body", key: "price", type: "string", description: "Updated decimal price" },
          { flag: "is-active", target: "body", key: "is_active", type: "boolean", description: "Active flag" },
        ],
      },
      {
        name: "delete",
        aliases: ["rm"],
        summary: "Delete a delivery method",
        method: "DELETE",
        path: "/delivery-methods/:id",
        confirmMessage: "Delete this delivery method?",
        params: [{ name: "id", description: "Delivery method UUID", required: true }],
      },
    ],
  },
  {
    name: "carts",
    aliases: ["cart"],
    summary: "Work with server-priced storefront carts (pk_ or sk_)",
    actions: [
      {
        name: "create",
        summary: "Create a new cart (returns cart + one-time cart_token)",
        method: "POST",
        path: "/carts",
        flags: [
          { flag: "coupon-code", target: "body", key: "coupon_code", type: "string", description: "Optional coupon code" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a cart (requires --cart-token)",
        method: "GET",
        path: "/carts/:id",
        requiresCartToken: true,
        params: [{ name: "id", description: "Cart UUID", required: true }],
      },
      {
        name: "update",
        summary: "Update cart lines, contact, delivery, or coupon (requires --cart-token)",
        method: "PATCH",
        path: "/carts/:id",
        requiresCartToken: true,
        params: [{ name: "id", description: "Cart UUID", required: true }],
        flags: [
          { flag: "coupon-code", target: "body", key: "coupon_code", type: "string", description: "Coupon code" },
        ],
      },
      {
        name: "pay",
        summary: "Freeze cart and start Stripe payment (requires --cart-token)",
        method: "POST",
        path: "/carts/:id/payment",
        requiresCartToken: true,
        params: [{ name: "id", description: "Cart UUID", required: true }],
      },
      {
        name: "cancel-payment",
        summary: "Cancel in-progress cart payment and reopen cart (requires --cart-token)",
        method: "DELETE",
        path: "/carts/:id/payment",
        requiresCartToken: true,
        params: [{ name: "id", description: "Cart UUID", required: true }],
      },
    ],
  },
  {
    name: "checkout",
    summary: "Storefront checkout configuration",
    actions: [
      {
        name: "config",
        summary: "Get storefront Stripe publishable key config",
        method: "GET",
        path: "/checkout/config",
      },
    ],
  },
  {
    name: "events",
    aliases: ["event", "evt"],
    summary: "Inspect and tail the immutable domain event stream",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List domain events (oldest first)",
        method: "GET",
        path: "/events",
        paginated: true,
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "type", target: "query", key: "type", type: "string", description: "Filter by event type (e.g. order.paid)" },
        ],
        columns: [
          { key: "id", header: "EVENT ID" },
          { key: "type", header: "TYPE" },
          { key: "subject_type", header: "SUBJECT" },
          { key: "subject_id", header: "SUBJECT ID" },
          { key: "created_at", header: "CREATED" },
        ],
        examples: [
          "consolidate events list --type order.paid --limit 25",
          "consolidate events listen --type order.paid",
        ],
      },
      {
        name: "get",
        summary: "Retrieve a single event with its immutable snapshot",
        method: "GET",
        path: "/events/:id",
        params: [{ name: "id", description: "Event ID (e.g. evt_...)", required: true }],
      },
      {
        name: "types",
        summary: "List all available business event types",
        method: "GET",
        path: "/event_types",
        columns: [
          { key: "type", header: "EVENT TYPE" },
          { key: "group", header: "GROUP" },
          { key: "subjectType", header: "SUBJECT" },
          { key: "description", header: "DESCRIPTION", maxWidth: 48 },
        ],
      },
    ],
  },
  {
    name: "webhooks",
    aliases: ["webhook", "webhook-endpoints", "wh"],
    summary: "Manage signed webhook endpoints, deliveries, and local forwarding",
    actions: [
      {
        name: "list",
        aliases: ["ls"],
        summary: "List configured webhook endpoints",
        method: "GET",
        path: "/webhook_endpoints",
        columns: [
          { key: "url", header: "URL", maxWidth: 40 },
          { key: "is_active", header: "ACTIVE" },
          { key: "event_types", header: "EVENTS", maxWidth: 32 },
          { key: "id", header: "ID" },
        ],
      },
      {
        name: "get",
        summary: "Retrieve a webhook endpoint",
        method: "GET",
        path: "/webhook_endpoints/:id",
        params: [{ name: "id", description: "Webhook endpoint UUID", required: true }],
      },
      {
        name: "create",
        summary: "Create a webhook endpoint (prints signing secret once)",
        method: "POST",
        path: "/webhook_endpoints",
        flags: [
          { flag: "url", target: "body", key: "url", type: "string", description: "HTTPS destination URL", required: true },
          { flag: "description", target: "body", key: "description", type: "string", description: "Optional note" },
          { flag: "event-types", target: "body", key: "event_types", type: "json", description: 'JSON array of event types, e.g. \'["*"]\'', required: true },
        ],
        examples: [
          'consolidate webhooks create --url https://example.com/hook --event-types \'["order.paid","customer.created"]\'',
        ],
      },
      {
        name: "update",
        summary: "Update a webhook endpoint",
        method: "PATCH",
        path: "/webhook_endpoints/:id",
        params: [{ name: "id", description: "Webhook endpoint UUID", required: true }],
        flags: [
          { flag: "url", target: "body", key: "url", type: "string", description: "Updated URL" },
          { flag: "description", target: "body", key: "description", type: "string", description: "Updated note" },
          { flag: "event-types", target: "body", key: "event_types", type: "json", description: "Updated JSON array of event types" },
          { flag: "is-active", target: "body", key: "is_active", type: "boolean", description: "Enable/disable endpoint" },
        ],
      },
      {
        name: "delete",
        aliases: ["rm"],
        summary: "Delete a webhook endpoint",
        method: "DELETE",
        path: "/webhook_endpoints/:id",
        confirmMessage: "Delete this webhook endpoint?",
        params: [{ name: "id", description: "Webhook endpoint UUID", required: true }],
      },
      {
        name: "rotate-secret",
        summary: "Rotate a webhook endpoint's signing secret (24h overlap)",
        method: "POST",
        path: "/webhook_endpoints/:id/rotate_secret",
        confirmMessage: "Rotate this endpoint's signing secret?",
        params: [{ name: "id", description: "Webhook endpoint UUID", required: true }],
      },
      {
        name: "deliveries",
        summary: "List delivery attempts for a webhook endpoint",
        method: "GET",
        path: "/webhook_endpoints/:id/deliveries",
        paginated: true,
        params: [{ name: "id", description: "Webhook endpoint UUID", required: true }],
        flags: [
          ...PAGINATION_FLAGS,
          { flag: "status", target: "query", key: "status", type: "string", description: "pending|delivered|failed" },
        ],
        columns: [
          { key: "event_type", header: "EVENT" },
          { key: "status", header: "STATUS" },
          { key: "attempts", header: "TRIES", align: "right" },
          { key: "last_status_code", header: "HTTP", align: "right" },
          { key: "created_at", header: "QUEUED" },
          { key: "id", header: "ID" },
        ],
      },
      {
        name: "resend",
        summary: "Resend a failed webhook delivery",
        method: "POST",
        path: "/webhook_deliveries/:id/resend",
        params: [{ name: "id", description: "Webhook delivery UUID", required: true }],
      },
    ],
  },
];

export function findResource(name: string): ResourceSpec | undefined {
  const lower = name.toLowerCase();
  return RESOURCE_CATALOG.find(
    (r) => r.name === lower || r.aliases?.includes(lower),
  );
}

export function findAction(resource: ResourceSpec, actionName: string): ActionSpec | undefined {
  const lower = actionName.toLowerCase();
  return resource.actions.find(
    (a) => a.name === lower || a.aliases?.includes(lower),
  );
}

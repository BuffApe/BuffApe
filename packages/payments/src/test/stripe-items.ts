type Json = Record<string, unknown>;

/** The checkout's actual lines, with the prices expanded as a subscription reports them. */
export function checkoutItems(form: URLSearchParams, prices: Json[]) {
  const items: Json[] = [];
  for (let i = 0; form.has(`line_items[${i}][price]`); i += 1) {
    items.push({
      id: `si_checkout_${i}`,
      price: prices.find((p) => p.id === form.get(`line_items[${i}][price]`)),
      quantity: Number(form.get(`line_items[${i}][quantity]`)),
      current_period_end: 1_798_761_600,
    });
  }
  return items;
}

/** Stripe keeps an item's ID on updates, removes deleted items and gives new items new IDs. */
export function updateItems(sub: Json, form: URLSearchParams, prices: Json[]) {
  const items = [...(sub.items as { data: Json[] }).data];
  for (let i = 0; form.has(`items[${i}][id]`) || form.has(`items[${i}][price]`); i += 1) {
    const id = form.get(`items[${i}][id]`);
    const old = items.findIndex((item) => item.id === id);
    if (form.get(`items[${i}][deleted]`) === 'true') {
      if (old >= 0) items.splice(old, 1);
      continue;
    }
    const item = {
      ...(old >= 0 ? items[old] : { id: `si_added_${i}`, current_period_end: 1_798_761_600 }),
      price: form.has(`items[${i}][price]`)
        ? prices.find((p) => p.id === form.get(`items[${i}][price]`))
        : items[old]?.price,
      quantity: Number(form.get(`items[${i}][quantity]`)),
    };
    if (old >= 0) items[old] = item;
    else items.push(item);
  }
  sub.items = { data: items };
  return sub;
}

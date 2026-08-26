const fetch = require('node-fetch');
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

  const { productId, price, buyerId } = req.body;

  try {
    // Create local pending order record
    const { data: order, error } = await supabase.from('orders').insert([{
      buyer_id: buyerId,
      product_id: productId,
      quantity: 1,
      total_amount: price,
      payment_status: 'pending'
    }]).select().single();

    if (error) throw error;

    // Call PayMongo Checkout API
    const encodedKey = Buffer.from(process.env.PAYMONGO_SECRET_KEY + ':').toString('base64');
    const paymongoResponse = await fetch('https://api.paymongo.com/v1/checkout_sessions', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Authorization': `Basic ${encodedKey}`
      },
      body: JSON.stringify({
        data: {
          attributes: {
            line_items: [{
              currency: 'PHP',
              amount: Math.round(price * 100), // PayMongo expects centavos
              name: 'Office Supply Item',
              quantity: 1
            }],
            payment_method_types: ['gcash', 'card', 'paymaya'],
            success_url: `${process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : 'http://localhost:3000'}?status=success`,
            cancel_url: `${process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : 'http://localhost:3000'}?status=cancelled`,
            reference_number: order.id
          }
        }
      })
    });

    const paymongoData = await paymongoResponse.json();
    const checkoutUrl = paymongoData.data.attributes.checkout_url;
    const checkoutId = paymongoData.data.id;

    // Update order with checkout session id
    await supabase.from('orders').update({ paymongo_checkout_id: checkoutId }).eq('id', order.id);

    return res.status(200).json({ checkoutUrl });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message });
  }
};

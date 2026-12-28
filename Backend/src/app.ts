import express from 'express';
import helmet from 'helmet';
import { authRouter } from './modules/auth/auth.routes';
import { shopsRouter } from './modules/shops/shops.routes';
import { ordersRouter, vendorRouter } from './modules/orders/orders.routes';
import { assistantRouter } from './modules/assistant/assistant.routes';
import { occupancyRouter } from './modules/occupancy/occupancy.routes';
import './modules/copilot/copilot.routes';
import { insightsRouter } from './modules/insights/insights.routes';
import { errorHandler } from './middleware/error';
import { adminRouter } from './modules/admin/admin.routes';
import { paymentWebhookHandler, paymentsRouter } from './modules/payments/payments.routes';

export const app = express();
// Behind nginx, use the forwarded client IP so users do not share one rate limit.
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use(helmet());
app.post('/api/payments/webhook', express.raw({ type: 'application/json', limit: '64kb' }), paymentWebhookHandler);
app.use(express.json({ limit: '20kb' }));

app.use('/api/auth', authRouter);
app.use('/api/shops', shopsRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/vendor', vendorRouter);
app.use('/api/assistant', assistantRouter);
app.use('/api/occupancy', occupancyRouter);
app.use('/api/insights', insightsRouter);
app.use('/api/admin', adminRouter);
app.use(errorHandler);

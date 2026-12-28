import { app } from './app';
import { config } from './config';
import { startPaymentExpiryWorker } from './modules/payments/payment.service';

app.listen(config.port, () => console.log(`API on http://localhost:${config.port}`));
startPaymentExpiryWorker();

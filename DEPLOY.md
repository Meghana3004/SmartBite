# Deploying on one Linux server

You need a server with Docker and roughly 8 GB RAM, because Ollama runs the model on it. Without a GPU, replies will be slow.

1. Copy the repo to the server. Create `.env` in the root with long random `JWT_SECRET`, `DEVICE_KEY` and `DB_PASSWORD` (letters and digits only).
2. `docker compose -f docker-compose.prod.yml up -d --build`
3. Set up data and models:
```bash
C="docker compose -f docker-compose.prod.yml"
$C exec ollama ollama pull llama3.2
$C exec ollama ollama pull nomic-embed-text
$C exec api npm run db:migrate
$C exec api npm run db:seed
$C exec api npm run db:embed
```
4. Put HTTPS in front (for example Caddy or your host's load balancer) before sharing the link.
5. On the camera machine: `DEVICE_KEY=... python detector.py --api https://your-domain`

The seed accounts share a public password. That is acceptable only for a demo with made-up data.

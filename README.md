# A Cova do Tigre

Caça-níquel de taverna para RPG, com dólares fictícios. A carteira começa em US$ 1.000.000 e é vinculada ao cookie de sessão do navegador. O Firestore guarda o saldo e até oito rodadas por carteira. Navegadores diferentes usam carteiras próprias.

A aposta vai de US$ 1.000 a US$ 500.000 em dólares inteiros. Pares de Lua ou Chama pagam 2× e trincas pagam o multiplicador indicado na tabela. O retorno teórico e a chance de prêmio são calculados a partir dos pesos em `app/slot.ts`.

Use `pnpm install --frozen-lockfile` e `pnpm dev` para desenvolvimento local. Rode `pnpm check` e `pnpm build` para validar o projeto. Para publicar no Worker existente, execute `pnpm build:cloudflare` e `pnpm deploy:cloudflare` em ambiente autenticado.

Configure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` e `FIREBASE_PRIVATE_KEY` em `.env.local` para desenvolvimento. Na Cloudflare, use as variáveis de execução e armazene a chave como segredo. A conta de serviço precisa ler e gravar no Firestore. A coleção `casino_wallets` surge na primeira rodada ou reinício. O navegador acessa apenas a API do site.


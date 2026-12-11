# A Cova do Tigre

Clube de jogos de RPG com dólares fictícios, caça-níquel e blackjack. O Firebase Authentication gerencia contas por e-mail e senha. O servidor lê e atualiza carteiras no Firestore usando a conta de serviço do Worker. Cada UID recebe uma carteira própria com US$ 1.000.000. As carteiras anônimas antigas permanecem separadas.

O painel Administração permite escolher um jogador, consultar seu saldo e creditar ou debitar dólares. Configure FIREBASE_INITIAL_MASTER_UID com o UID do mestre. A conta proprietária do projeto também recebe acesso após verificar seu e-mail no Firebase. Ajustes concorrentes usam revisão e precondição de escrita.

Defina FIREBASE_PROJECT_ID, FIREBASE_API_KEY, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY no ambiente do servidor. Ative o provedor e-mail/senha no Firebase. Guarde a chave privada como segredo.

Use pnpm install --frozen-lockfile e pnpm dev para desenvolver. Execute pnpm build para validar. A Cloudflare publica a branch main com pnpm build:cloudflare e pnpm deploy:cloudflare.

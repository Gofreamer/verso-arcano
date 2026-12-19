# A Cova do Tigre

Clube de jogos de RPG com dólares fictícios, caça-níquel e blackjack. O Firebase Authentication gerencia contas por e-mail e senha. O servidor lê e atualiza carteiras no Firestore usando a conta de serviço do Worker. Cada UID recebe uma carteira própria com US$ 1.000.000. As carteiras anônimas antigas permanecem separadas.

O painel Administração permite escolher um jogador, consultar seu saldo e creditar ou debitar dólares. O servidor autoriza apenas a conta de mestre com e-mail verificado definida em app/api/conta/auth.ts. Ajustes concorrentes usam revisão e precondição de escrita.

Defina FIREBASE_PROJECT_ID, FIREBASE_API_KEY, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY no ambiente do servidor. Ative o provedor e-mail/senha no Firebase. Guarde a chave privada como segredo.

Use pnpm install --frozen-lockfile e pnpm dev para desenvolver. Execute pnpm build para validar. A Cloudflare publica a branch main com pnpm build:cloudflare e pnpm deploy:cloudflare.


## Sinuca do Tigre

Acesse a mesa pelo Salão. O treino não altera a carteira. O desafio custa US$ 1.000 fictícios, paga US$ 3.000 fictícios no total pela vitória e reembolsa a entrada em empate. A partida fica salva para retomar e o servidor resolve ambas as tacadas e liquida a carteira. As partidas usam uma coleção privada nova (`casino_pool`), já coberta pelas regras existentes; não há mudança nas regras nem segredo novo. Nenhum saldo tem valor monetário.

## Blackjack clássico

A Cova usa seis baralhos e a banca para no 17, inclusive suave. Blackjack natural paga 3:2; vitória comum, 1:1; empate devolve a entrada. A mesa permite dobrar, dividir até quatro mãos e seguro opcional quando a banca mostra ás (lucro 2:1 se houver blackjack da banca). Áses divididos recebem uma carta por mão e não podem ser divididos de novo nem dobrados. A carteira é fictícia e aceita meia ficha nos pagamentos. O servidor nunca envia o baralho restante e só revela a carta fechada da banca no desfecho. Valide com `pnpm test:blackjack`.

# A Cova do Tigre

Clube de jogos de RPG com dólares fictícios, caça-níquel e blackjack. O Firebase Authentication gerencia contas por e-mail e senha. O servidor lê e atualiza carteiras no Firestore usando a conta de serviço do Worker. Cada UID recebe uma carteira própria com US$ 1.000.000. As carteiras anônimas antigas permanecem separadas.

O painel Administração permite escolher um jogador, consultar seu saldo e creditar ou debitar dólares. O servidor autoriza apenas a conta de mestre com e-mail verificado definida em app/api/conta/auth.ts. Ajustes concorrentes usam revisão e precondição de escrita.

Defina FIREBASE_PROJECT_ID, FIREBASE_API_KEY, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY no ambiente do servidor. Ative o provedor e-mail/senha no Firebase. Guarde a chave privada como segredo.

Use pnpm install --frozen-lockfile e pnpm dev para desenvolver. Execute pnpm build para validar. A Cloudflare publica a branch main com pnpm build:cloudflare e pnpm deploy:cloudflare.


## Sinuca do Tigre

Acesse a mesa pelo Salão. O treino não altera a carteira. A saída deixa a mesa aberta. A primeira bola lisa ou listrada encaçapada sem falta a partir da tacada seguinte define o grupo de quem jogou; o outro lado fica com o grupo oposto. Se caírem dos dois grupos na mesma tacada, vale a ordem da primeira queda. Somente depois de limpar o próprio grupo vale encaçapar a 8. Partidas salvas antes dessa regra mantêm a divisão original até terminar. O desafio aceita entradas inteiras a partir de 1.000 fichas fictícias. Noobinho tem teto de 3.000, Especialista (bot original) de 500.000, e Infernal não tem teto de modo: depende do saldo e da capacidade numérica da carteira. A vitória devolve 3× a aposta no Noobinho e Especialista, ou 9× no Infernal (o triplo das mesas normais, incluindo a entrada); empate devolve a entrada em qualquer modo. O modo não muda depois que a partida começa. Partidas antigas continuam como Especialista. A partida fica salva para retomar e o servidor resolve ambas as tacadas e liquida a carteira. A guia de mira também mostra a trajetória estimada da branca após um quique na parte reta da tabela, até o próximo obstáculo. Perto das bocas das caçapas, não prevê o rebote da quina. As partidas usam uma coleção privada nova (`casino_pool`), já coberta pelas regras existentes; não há mudança nas regras nem segredo novo. Nenhum saldo tem valor monetário.

## Blackjack clássico

A Cova usa seis baralhos e a banca para no 17, inclusive suave. Blackjack natural paga 3:2; vitória comum, 1:1; empate devolve a entrada. A mesa permite dobrar, dividir até quatro mãos e seguro opcional quando a banca mostra ás (lucro 2:1 se houver blackjack da banca). Áses divididos recebem uma carta por mão e não podem ser divididos de novo nem dobrados. A carteira é fictícia e aceita meia ficha nos pagamentos. O servidor nunca envia o baralho restante e só revela a carta fechada da banca no desfecho. Valide com `pnpm test:blackjack`.

## Aviãozinho da Cova

No Salão, abra **Aviãozinho da Cova**. O voo é individual, usa apenas o saldo fictício do RPG e não tem depósito nem saque. Escolha uma entrada inteira de 1.000 a 500.000 fichas. Após a contagem de decolagem, retire antes que o voo termine para receber o valor da entrada multiplicado, arredondado para baixo em fichas inteiras (até 100×). O resultado é aleatório e independente; pode terminar já na decolagem. A animação estima o valor para exibição, mas o horário de recebimento do servidor decide a retirada.

A rodada e a carteira são atualizadas juntas; retomar a página não reinicia o voo, e refazer a mesma retirada não duplica o pagamento. O cliente não recebe o instante de encerramento antes da hora, e nenhuma regra de Firestore ou credencial nova é necessária: `casino_flight` usa a mesma política de acesso exclusivo pelo Worker. Valide com `pnpm test:voo`.

### Resposta dos jogos

No Aviãozinho, a decolagem começa no horário anunciado. O navegador acompanha a mudança de fase por uma consulta mantida aberta, encerrada pelo servidor na decolagem ou na queda. Ao clicar em retirar, a interface congela o multiplicador na hora e só credita as fichas depois da confirmação. O relógio e o saldo do servidor continuam valendo. No caça-níquel, resultado e carteira atualizam juntos assim que a resposta chega, sem duração mínima do giro. A Sinuca mantém o replay, com opção de pular a parte visual.

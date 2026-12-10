# A Cova do Tigre

Caça-níquel de taverna para RPG. Cada navegador começa com 500 fichas fictícias. A sessão e o saldo são locais, sem login e sem integração com o Firebase.

A aposta é descontada a cada rodada. Um par paga 2× e uma trinca paga o multiplicador indicado na tabela. Reiniciar a sessão repõe as 500 fichas.

Use `pnpm install --frozen-lockfile` e `pnpm dev` para desenvolvimento local. Rode `pnpm check` e `pnpm build` para validar o projeto. Para publicar no Worker existente, execute `pnpm build:cloudflare` e `pnpm deploy:cloudflare` em ambiente autenticado.

# Acompanhamento de ativos (SUENAGA Wealth)

Painel para acompanhar preços, variações e gráficos dos ativos que você usa nas carteiras.
A lista de ativos fica salva no Netlify: você edita com senha e qualquer pessoa com o link vê a mesma lista.

## O que tem na pasta

- `public/index.html`: o painel
- `netlify/functions/`: funções de cotações, busca de ativos, CDI, lista salva e patrimônio dos fundos
- `netlify/lib/`: código e base inicial do patrimônio
- `netlify.toml` e `package.json`: configuração do Netlify (não precisa mexer)

## Publicar pela primeira vez

### Parte 1: GitHub

1. Extraia o zip. Vai aparecer a pasta `painel-ativos`.
2. Entre em github.com, clique no **+** (canto superior direito) e em **New repository**.
3. Em **Repository name** escreva `painel-ativos`, marque **Private** e clique em **Create repository**.
4. Na página do repositório vazio, clique no link **uploading an existing file**.
5. Abra a pasta `painel-ativos` no seu computador, selecione tudo que está dentro dela (Ctrl+A) e arraste para a página do GitHub. Arraste o conteúdo, não a pasta em si.
6. Espere a lista carregar. Confira se aparecem `public/index.html`, `netlify/functions/historico.mjs`, `netlify.toml` e `package.json`.
7. Clique em **Commit changes**.

### Parte 2: Netlify

8. Entre em app.netlify.com e clique em **Add new project** (em algumas contas aparece como **Add new site**) e depois em **Import an existing project**.
9. Escolha **GitHub** e selecione o repositório `painel-ativos`.
10. Na tela de configuração:
    - **Project name**: escolha o endereço, por exemplo `suenagaativos` (o site fica em suenagaativos.netlify.app).
    - **Build command**: deixe em branco.
    - **Publish directory**: `public` (normalmente já vem preenchido).
11. Ainda nessa tela, clique em **Add environment variables** e crie:
    - **Key**: `PAINEL_SENHA`
    - **Value**: a senha que você vai usar para editar a lista
12. Clique em **Deploy**. Espere o status ficar **Published**.

Se esquecer o passo 11: vá em **Project configuration > Environment variables**, crie a `PAINEL_SENHA` e depois em **Deploys > Trigger deploy > Deploy project** (isso gasta um deploy).

### Parte 3: Conferir

13. Abra `https://SEU-ENDERECO.netlify.app/api/historico?symbols=VWRA.L,LFTB11.SA` (troque pelo seu endereço). Deve aparecer um texto com números. Se aparecer "erro", me mande o print.
14. Abra o site. Na primeira vez ele mostra uma lista padrão.
15. Clique em **Editar lista**, digite a senha, ajuste o que quiser e clique em **Salvar lista**. A partir daí todo mundo vê a sua lista.

## Como usar

- **Visão geral**: preço, variação do dia, do mês, do ano e de 12 meses, com a tendência de 12 meses. Clique num ativo para abrir o gráfico.
- **Hoje**: gráfico do dia de 5 em 5 minutos para cada ativo, com a linha do fechamento anterior. Em cima fica o gráfico grande do ativo escolhido; embaixo, um quadro pequeno para cada ativo da lista.
- **Gráfico do ativo**: preço no período (1M a Máx.), retorno, retorno ao ano, volatilidade, maior queda e o gráfico de quedas.
- **Patrimônio do fundo (AuM)**: fica na aba Gráfico do ativo, abaixo das quedas. Mostra o patrimônio atual, a variação, a captação líquida estimada, a tração dos últimos 6 meses, o porte e dois gráficos (evolução e entrada/saída por mês). Não aparece para cripto, câmbio, índices e CDI.
- **Comparar**: até 6 ativos em base 100, com o CDI como referência.
- **Moeda original / Em reais**: em reais, ativos em dólar, libra ou euro são convertidos pelo câmbio de cada dia, então a variação já inclui o câmbio.
- **Editar lista**: buscar e adicionar ativos, trocar nome e grupo, mudar a ordem, remover. Só vale para todos depois de **Salvar lista**.

## Códigos dos ativos (padrão do Yahoo)

- B3: final `.SA` (LFTB11.SA). Se digitar só `LFTB11`, o painel completa sozinho.
- Londres: final `.L` (VWRA.L)
- Cripto: `BTC-USD`, `ETH-USD`
- Câmbio: `USDBRL=X`, `EURBRL=X`
- Índices: `^BVSP` (Ibovespa), `^GSPC` (S&P 500)
- CDI: digite `CDI` (vem do Banco Central)

## Limites conhecidos

- O Yahoo não é uma fonte oficial: as cotações têm atraso e o serviço pode mudar sem aviso.
- Alguns ETFs de renda fixa da B3 (B5P211, IMAB11 e parecidos) têm no Yahoo um trecho de preço congelado entre 2023 e jan/2026. O painel retira esses trechos e avisa embaixo do gráfico.
- As cotações têm o atraso da fonte (cerca de 15 minutos na B3 e 20 minutos em Londres), e o painel guarda cada consulta por até 5 minutos. Com o site aberto, ele se atualiza sozinho a cada 10 minutos.
- O Yahoo às vezes deixa de publicar o fechamento diário de ETFs da B3 e de Londres por alguns pregões. O painel completa esses dias com as cotações de hora em hora e calcula a variação do dia pelo fechamento anterior que o Yahoo informa na consulta do dia.
- No período Máx. os gráficos usam fechamentos semanais. O CDI vai no máximo até 10 anos (limite do Banco Central).
- Patrimônio dos ETFs da B3: CVM (valor quase diário e histórico mensal desde fev/2024). A CVM pode demorar até 90 dias para mostrar um mês em que a carteira está em sigilo; nesse caso falta o ponto daquele mês.
- Patrimônio dos ETFs de Londres: Vanguard (VWRA), iShares (IWMO e EMVL) e, para os demais, o total do fundo no Yahoo, sem histórico anterior. O painel guarda o valor todo dia às 9h30 de Brasília, e o gráfico cresce a partir daí.
- A captação é uma estimativa: variação do patrimônio menos o efeito do preço do ETF no período.
- ETF da B3 lançado depois de dez/2026 precisa ser incluído na lista `netlify/lib/aum-dados.mjs`.

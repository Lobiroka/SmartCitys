# Avaliação Final - Grupo G4

O SmartCitys é um aplicativo Android/iOS (React Native com Expo Router) para registro e acompanhamento de ocorrências urbanas, com mapa, GPS, foto, autenticação via Keycloak e painel do gestor. O repositório próprio do grupo (`grupos/g4`) contém o app em `apps/mobile`, a API em `apps/backend` (Gateway, Demand e Metrics, com Prisma/PostgreSQL), a ETL em `pipelines/recife` e a documentação de evidências em `docs/`. A avaliação foi feita por leitura do código, sem execução do app, do build nem dos testes.

## Membros

- FRANCISCO ÍTALO MACHADO DANTAS
- JOÃO EDUARDO MONTEIRO CAVALCANTI
- JONAS DE LIMA NETO
- JULIO BEZERRA COELHO
- LEONARDO FELIPE DEMÉTRIUS LINS NASCIMENTO
- LUIZ HENRIQUE DA SILVA NEVES
- MATHEUS JOSÉ CARDOSO LUNA
- MATHEUS RANGEL KIRZNER
- PAULO CESAR FERREIRA DE ASSIS
- ROBSON SANDRO ANDRADE CUNHA FILHO
- VICTOR GABRIEL FIGUEIRA DOS SANTOS

## Tabela de Avaliação (Total: 4,0 pontos)

| Item | Acompanhamento | Máx | Nota | Evidência / Observações |
|---|---|---|---|---|
| 1. Estado global (useContext/Zustand) | 06/11 | 0,25 | 0,25 | Contexto global de sessão em `apps/mobile/src/features/auth/contexts/AuthSessionContext.ts` e `AuthSessionProvider.tsx`, consumido por `useAuthSession.ts`. Não há `demandStore`: o estado das demandas fica nos ViewModels de cada tela. Zustand não é usado. |
| 2. Cadastro, login/logout e perfis | 06/11 | 0,25 | 0,25 | Login e cadastro pelo Keycloak (`apps/mobile/src/features/auth/services/keycloak/requestKeycloakTokens.ts`, intents `login`/`signup` em `KeycloakAuthSessionService.ts`). Logout com revogação do refresh token em `KeycloakAuthSessionService.performSignOut`. Perfis por papel: `hasManagerRole.ts` no app e `roleMiddleware` em `apps/backend/demand-service/src/middlewares/roleMiddleware.ts`. |
| 3. Sessão persistente, token nas requisições e rotas protegidas | 06/11 | 0,25 | 0,25 | Tokens em `ExpoSecureAuthTokenStorage.ts` (SecureStore, chave `auth.tokens`). Cabeçalho `Authorization: Bearer` em `apps/mobile/src/shared/http/AuthenticatedFetchHttpClient.ts`. Rotas protegidas com `Stack.Protected` em `apps/mobile/src/navigation/RootNavigator.tsx`. No backend, `authMiddleware.ts` valida o JWT com `verifyAccessToken.ts`. |
| 4. CRUD de demandas com API REST real e banco | 06/11 | 0,25 | 0,25 | `apps/backend/demand-service/src/routes/demandRoutes.ts` com CRUD e persistência via Prisma (`prisma/schema.prisma`, migrations versionadas). O app consome a API em `ApiOccurrenceService.ts`. Não há dados mockados em `src/` fora de testes. |
| 5. Notificações (Expo Notifications) ligadas ao status | 13/11 | 0,25 | 0,25 | Mudança de status dispara push em `denunciaService.ts` (`updateDenunciaStatus`, chamada a `sendOccurrenceStatusNotification`). Registro de dispositivo em `PushNotificationService.ts` (app) e `pushDeviceController.ts` (API). Há evidência de push real recebido em `docs/tas-evidence/final-apk-1.0.2-2026-11-24/` (print `06-push-real-recebido.png` e `manager-update.xml`). |
| 6. Segurança integrada e métricas no painel do gestor | 13/11 | 0,25 | 0,125 | Controle de acesso integrado (`roleMiddleware`, `gestorController.ts`). O painel (`DashboardView.tsx`, `dashboardAggregation.ts`) mostra total de demandas e apenas a contagem de **saneamento** como categoria. Não há distribuição por todas as categorias nem **tempo médio de atendimento**. |
| 7. Filtros por categoria/tipo, região e status, integrados à API | 13/11 | 0,25 | 0,125 | Não integrado à API. O backend ignora `search`/`status` (`cidadaoController.ts` só usa `parsePagination`; `denunciaService.listDenunciasByCidadao` filtra só por `cidadao_id`). O app envia esses parâmetros em `ApiOccurrenceService.ts` (linhas 105-111) sem efeito. A filtragem real é local (`filterOccurrences` em `useOccurrenceListViewModel.ts`), só por texto e status. Não há filtro por categoria nem região na lista. Os 6 testes de filtro em `TS04_filtros_avancados.test.ts` estão com `it.skip`. |
| 8. Configuração EAS e primeiro build (APK/IPA) | 13/11 | 0,25 | 0,25 | `apps/mobile/eas.json` (perfis development e preview, `buildType: apk`). `app.config.ts` exige projectId e URL HTTPS da API no perfil de build. Registro do build EAS em `docs/tas-evidence/final-apk-1.0.2-2026-11-24/build.json` (status FINISHED, commit 18dfe1c). |
| 9. Atualizações OTA com expo-updates | 20/11 | 0,25 | 0,25 | `expo-updates` em `apps/mobile/package.json`. `app.config.ts` configura `updates` e `runtimeVersion: appVersion`. Publicação automática de OTA em `.github/workflows/testes-unitarios.yml` (`eas update --channel preview`), com guarda de HEAD da main. |
| 10. Modo offline básico e cache local (AsyncStorage) | 20/11 | 0,25 | 0,125 | Sessão preservada no SecureStore (não AsyncStorage), o que atende em parte. Não há cache local de demandas consultadas: nenhuma ocorrência de `AsyncStorage` ou de cache em `apps/mobile/src`. Sem rede, as telas exibem erro. |
| 11. Loading, validação de formulários e erros de API | 20/11 | 0,25 | 0,25 | Estados de carregamento e erro nos ViewModels (`useOccurrenceFormViewModel.ts`, `setError` com mensagens de validação, ex.: "Preencha título e descrição."). Erros tipados em `HttpRequestError.ts` com mensagens por status em `AuthenticatedFetchHttpClient.ts`. Validação também no backend (`denunciaService.ts`). |
| 12. Organização arquitetural (MVVM, sem duplicação) | 20/11 | 0,25 | 0,125 | Boa separação em `features/*` (models, services, viewmodels, screens) e mapeadores de DTO (`mapOccurrenceApiDto.ts`). Sobras do template Expo sem uso no fluxo: `components/parallax-scroll-view.tsx`, `hello-wave.tsx`, `external-link.tsx`, `app/(tabs)/explore.tsx` e `app/modal.tsx`. Dois diretórios de serviço de ocorrências (`occurrences/services` e `occurrences/services/api`) e `components/ui` com `action-button.tsx` pouco usado. |
| 13. Refinamento de UX/UI com GlueStack UI e/ou NativeWind | 27/11 | 0,25 | 0,125 | `@gluestack-ui/core` e `nativewind` instalados (`apps/mobile/package.json`). Uso mínimo: `className` só aparece em `components/ui/action-button.tsx`, usado apenas em `ManagerOccurrenceListScreen.tsx`. As telas usam `StyleSheet`. A melhoria visual em relação à U1 não pôde ser verificada sem executar o app. |
| 14. Fluxo end-to-end (cadastro → demanda com foto/GPS → filtros → status → notificação) | 27/11 | 0,25 | 0,25 | Evidência documentada: `README.md` (raiz), `docs/tas-evidence/final-apk-1.0.2-2026-11-24/README.md` e capturas 01 a 07, além do screencast `docs/screencast-smartcitys-integrado.mp4` (2min46s). Os passos estão no código (`expo-camera` e `expo-location` no `app.json`; `OccurrenceFormScreen.tsx`). Ressalva: o filtro do passo 3 é local (item 7). A validação do fluxo não foi refeita. |
| 15. Build final empacotado (APK/IPA) executável | 27/11 | 0,25 | 0,125 | O APK `docs/SmartCitys-1.0.2.apk` é apenas um ponteiro Git LFS de 134 bytes neste clone (git-lfs não instalado). Não existe `G4-*.apk` em `pi/APKs/` (a pasta tem G1, G2, G3, G5, G6 e G8). Há evidência forte: build.json, hash SHA-256 `a2eacb17...`, `apk-verification.json`, configuração de build e relatórios Maestro. O binário não foi testado. |
| 16. Repositório documentado (README, env, DB, endpoints, vídeo) | 27/11 | 0,25 | 0,25 | `README.md` com execução, variáveis (`apps/mobile/.env.example`, `.env.team.example`), banco (`apps/backend/README.md`, migrations Prisma). Contrato OpenAPI 3.0.3 em `docs/api/openapi.json` (17 caminhos). Link do screencast no README, arquivo `docs/screencast-smartcitys-integrado.mp4` presente (6,8 MB, não é ponteiro LFS). |
| **TOTAL** | | **4,00** | **3,25** | |

## Pontos Positivos

- Autenticação completa e coerente em ponta a ponta: `apps/mobile/src/features/auth/services/keycloak/KeycloakAuthSessionService.ts` (refresh, logout com revogação) e `apps/backend/demand-service/src/config/verifyAccessToken.ts` (validação JWT do lado da API).
- Autorização no backend por papel, não confiando no cliente: `apps/backend/demand-service/src/routes/demandRoutes.ts` com `roleMiddleware('gestor')` nas rotas de gestão.
- Push ao cidadão acoplado ao fluxo de status, com transação e timeout: `apps/backend/demand-service/src/services/denunciaService.ts` (`updateDenunciaStatus`).
- Evidências de aceite muito bem documentadas, com hash do APK e relatórios de execução: `docs/tas-evidence/final-apk-1.0.2-2026-11-24/`.
- Organização MVVM por feature com testes unitários nos ViewModels e serviços, por exemplo `apps/mobile/src/features/occurrences/viewmodels/useOccurrenceFormViewModel.test.tsx`.

## Pontos de Melhoria / Pendências

- Implementar filtros reais na API: aceitar `search`, `status`, `categoria` e `regiao` em `apps/backend/demand-service/src/controllers/cidadaoController.ts` e em `denunciaService.ts`, e ativar os 6 testes `it.skip` de `TS04_filtros_avancados.test.ts`.
- Adicionar filtros de categoria e região na tela de lista (`OccurrenceListScreen.tsx`), hoje só há busca por texto e status.
- Completar o painel do gestor: distribuição por todas as categorias (não só `SANEAMENTO` em `dashboardAggregation.ts`) e tempo médio de atendimento, que não aparece no código.
- Implementar cache local de demandas consultadas com AsyncStorage (ou equivalente) para o modo offline básico.
- Colocar o APK em `pi/APKs/` com o nome `G4-*.apk` (o `docs/SmartCitys-1.0.2.apk` depende de Git LFS para existir como binário).
- Remover templates não usados (`explore.tsx`, `modal.tsx`, `parallax-scroll-view.tsx`, `hello-wave.tsx`, `external-link.tsx`) e unificar os dois diretórios de serviços de ocorrência.
- Usar Gluestack ou NativeWind de forma real nas telas, já que hoje o uso é residual em um componente.
- Hoje há alterações não commitadas em `grupos/g4/package.json` e `package-lock.json` no clone avaliado. Não foram analisadas.

## Itens não verificados

- Screencast: foi verificada a existência do arquivo e do link no README, não o conteúdo do vídeo.
- Execução dos testes unitários (`npm run mobile:test`, `backend:test`) e de lint/TypeScript: não executados, por regra de somente leitura. Os números de testes citados em `README.md` não foram confirmados.
- Qualidade visual do refinamento de UX/UI em relação à U1 e a responsividade em dispositivos reais.
- Efetividade da validação de status pelo gestor em produção e o comportamento real do OTA publicado.

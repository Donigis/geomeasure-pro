# GeoMeasure Pro: medição de terrenos

Mede área, lados e perímetro de qualquer terreno sobre imagem de satélite. Serve para quem nunca mediu nada (**modo Simples**) e para arquitetos, engenheiros e topógrafos (**modo Profissional**).

## Abrir no computador

Dê dois cliques em **`Iniciar GeoMeasure.bat`**. Na primeira vez ele instala o que falta (precisa do [Node.js](https://nodejs.org), versão LTS) e abre o navegador.

Já funciona sem cadastro nem chave: satélite da Esri, ruas do OpenStreetMap, busca por endereço ou CEP e altitudes.

## Medir um terreno

1. **Ache o terreno.** Na busca, digite o endereço ou o CEP, ou cole um link ou coordenadas do Google Maps. Quem está no local pode tocar no botão de localização.
2. **Aperte "Começar a medir"** e toque em cada canto, dando a volta no terreno.
3. **Aperte "Concluir"** (ou toque de novo no canto 1).

Depois dá para arrastar os cantos, tocar no **+** de um lado para criar outro canto, comparar com a área da escritura e baixar PDF ou imagem.

Dicas:
- **Mira de precisão:** o alvo fica parado no centro e você move o mapa embaixo dele. Bom para celular.
- **Medir caminhando:** ande pela divisa com o celular e o GPS desenha o contorno.
- **Marcar onde estou:** fique parado 15 segundos sobre o canto.
- **Descontar:** tira da conta uma construção ou área de preservação.

## Modo Profissional

- Coordenadas em graus decimais, GMS e UTM SIRGAS 2000, com malha UTM no mapa.
- Vértice por latitude/longitude, UTM ou azimute e distância (para lançar uma matrícula).
- Confrontantes, memorial descritivo em minuta, desnível, declividade e área inclinada.
- Exporta PDF, DXF (AutoCAD, Revit, SketchUp), KML, KMZ, GeoJSON e CSV para Excel. Importa KML, KMZ, GeoJSON e CSV.
- "Ir até": distância e direção até um vértice, pelo GPS.

Distâncias e azimutes são geodésicos (Vincenty, elipsoide GRS80). A área é calculada em projeção equivalente local. São medidas sobre o terreno, sem redução ao plano UTM: comparadas a um CAD em UTM, diferem pelo fator de escala do fuso.

## Usar o Google Maps (opcional)

Abra **Configurações** (engrenagem), escolha **Google Maps** e siga os passos para criar a chave. Ative *Maps JavaScript API*, *Geocoding API* e *Elevation API*. O Google exige cartão e pode cobrar acima da cota gratuita. Se a chave falhar, o programa volta sozinho ao mapa gratuito.

## Instalar no Windows

Abra **`saida\Instalar GeoMeasure Pro.exe`**. Não pede senha de administrador nem precisa do Node.js, e pode ser copiado para outros computadores. Como o instalador não tem assinatura digital paga, o Windows pode mostrar um aviso azul: clique em *Mais informações* e *Executar assim mesmo*.

Para gerar o instalador de novo, dê dois cliques em **`Criar instalador.bat`**. Só é preciso se mudar algo na pasta `instalador`.

## Publicar na internet e usar no celular

Dê dois cliques em **`Publicar na internet.bat`**. Na primeira vez ele instala as ferramentas do GitHub, pede para você entrar na sua conta e cria um repositório público. O endereço do site aparece no final.

No celular, abra o endereço e escolha "Adicionar à tela inicial". O GPS só funciona por esse endereço `https`.

## Mudar o programa sem criar outro instalador

1. Altere os arquivos da pasta `src`.
2. Dê dois cliques em **`Publicar na internet.bat`**.

O site é atualizado em uns 2 minutos, e cada programa instalado busca a versão nova na próxima vez que for aberto com internet.

Para mudar só um computador, altere os arquivos da pasta `app` dentro da instalação (menu Iniciar > GeoMeasure Pro > Pasta de arquivos). Esse computador deixa de receber atualizações até você instalar de novo.

O site e o programa instalado guardam projetos separados. Para levar de um para o outro, use **Configurações > Salvar cópia**.

Regiões já vistas no mapa continuam disponíveis sem internet. A busca e as altitudes precisam de conexão.

Os mapas e serviços gratuitos têm limites de uso. Antes de vender o programa ou abri-lo a muita gente, confira os termos da Esri, do OpenStreetMap/Nominatim e do Open-Meteo (gratuito só para uso não comercial) ou use a chave do Google.

## Precisão

Marcar sobre satélite costuma errar cerca de 1 metro por canto, e a própria imagem pode estar deslocada alguns metros. O programa mostra a margem estimada. Serve para estudo, conferência e planejamento. Para escritura, cartório ou georreferenciamento, contrate um levantamento topográfico.

## Seus dados

Os projetos ficam só neste navegador. Use **Configurações > Salvar cópia** de vez em quando. O que você digita na busca é enviado ao serviço de endereços, e as coordenadas dos vértices, ao de altitudes quando você o aciona.

## Para desenvolvedores

`npm run dev` inicia, `npm test` roda os testes, `npm run build` gera a versão final.

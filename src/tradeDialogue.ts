export type SalesLanguage = 'en' | 'de' | 'zh';
export type SalesProduct = {
  name: string; en: string; de: string; model: string; spec: string; moq: number; leadDays: number;
};
type Inquiry = {quantity?: number; destination?: string; email?: string; needs: string[]};

// The sales preview uses the same intent matching for the conversation and the handoff.
const topics = {
  '产品规格': /规格|参数|功率|电压|型号|尺寸|介绍|\b(specs?|specifications?|power|wattage|voltage|models?|features?|dimensions?|leistung|spannung|modell|daten|maße)\b/i,
  '起订量': /起订|最小订单|最低订|最少.{0,8}[买订]|\b(moq|minimum|mindestmenge|mindestbestellmenge)\b/i,
  '贴牌定制': /定制|贴牌|印标|商标|品牌|包装|\b(logos?|oem|odm|private[ -]label|brand(?:ing)?|custom\w*|packaging|eigenmarke|marke|verpackung|anpassung)\b/i,
  '样品': /样品|样机|寄样|打样|\b(samples?|prototype|muster\w*|probe\w*)\b/i,
  '报价': /报价|价格|单价|多少钱|费用|\b(quot(?:e|es|ation)|pric(?:e|es|ing)|costs?|how much|offer|preis\w*|angebot|kosten|kostet|wie viel)\b/i,
  '交期与物流': /交期|交货|发货|发运|运费|运输|多久|出货|发到|送到|送至|送往|运到|运至|寄至|寄到|\b(lead[ -]?times?|delivery|deliver|ship\w*|how long|freight|fob|cif|ddp|liefer\w*|versand\w*|wie lange)\b/i,
  '认证核实': /认证|合规|证书|\b(certif\w*|compliance|ce|ukca|rohs|gs|ul|zertifi\w*|zulassung)\b/i,
};
type Topic = keyof typeof topics;
const topicNames = Object.keys(topics) as Topic[];

// Only count explicit units. Bare model numbers, wattages and delivery dates stay out.
const units = /(?<![a-z0-9_./-])(?<!\d,)([1-9]\d{0,2}(?:[.,]\d{3}){1,2}|[1-9]\d{0,8})\s*(?:台|件|个|套|只|(?:units?|pcs?|pieces?|sets?|stück|stk|einheiten|geräte)\b)/gi;
const port = /(?:\b(?:to|nach|cif|ddp|dap|destination:?)\s+(?:(?:the|die)\s+)?|(?:发到|送到|送至|送往|寄到|寄至|运至|运到|发往|发至|目的地[:是为]?)\s*)([a-zÀ-ž][a-zÀ-ž'-]{1,35}(?: [A-ZÀ-Þ][a-zÀ-ž'-]{1,25}){0,2}|[\u4e00-\u9fff]{2,12})/gi;
function readPort(text: string) {
  for (const match of text.matchAll(port)) {
    const city = match[1].split(/ (?:and|with|by|in|for|und|mit|bis|im|ab|on|next|please|if|before|this|from|what|is|or|für|oder|liefern|bestellen|bitte)\b|约?需要|大概|要?多久|多少钱|运费|报价|可以|的|吗|呢|几天|要多少/i)[0];
    // In English, an infinitive or a pronoun can also follow “to”.
    if (city && !/^(?:be|get|order|buy|purchase|know|see|place|receive|ship|deliver|make|check|test|pay|confirm|request|ask|discuss|customize|me|you|our|your|my|a|an)\b/i.test(city) && city !== 'us') return city;
  }
}

/** Pass buyer messages only. Later explicit details replace earlier values without retaining the transcript. */
export function extractInquiry(messages: string[]): Inquiry {
  const inquiry: Inquiry = {needs: []};
  for (const message of messages) {
    const text = message.normalize('NFKC');
    const email = text.match(/[\w.%+-]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,24}\b/i)?.[0];
    if (email) inquiry.email = email;
    const body = email ? text.replace(email, '') : text;
    for (const match of body.matchAll(units)) {
      if (/^\s*(?:样品|样机|samples?|muster)/i.test(body.slice(match.index + match[0].length))) continue;
      inquiry.quantity = Number(match[1].replace(/[.,]/g, ''));
    }
    const destination = readPort(body);
    if (destination) inquiry.destination = destination;
    for (const topic of topicNames) {
      if (topics[topic].test(body) && !inquiry.needs.includes(topic)) inquiry.needs.push(topic);
    }
  }
  return inquiry;
}

export function salesReply(input: string, language: SalesLanguage, product: SalesProduct): string {
  const {quantity, destination, needs} = extractInquiry([input]);
  const pick = (en: string, de: string, zh: string) => ({en, de, zh})[language];
  const {model, spec, moq, leadDays} = product;
  const productName = pick(product.en, product.de, product.name);
  const lines: string[] = [];
  if (needs.includes('产品规格') || (!needs.length && !quantity && !destination)) {
    lines.push(`${productName} · ${model} · ${spec}.`);
  }
  if (needs.includes('起订量') || quantity) {
    lines.push(pick(`Standard orders start at ${moq} units.`, `Die Mindestmenge beträgt ${moq} Stück.`, `标准款 ${moq} 件起订。`));
    if (quantity && quantity < moq) lines.push(pick('A smaller trial order needs approval.', 'Eine kleinere Testbestellung muss geprüft werden.', '小批量试单需单独确认。'));
  }
  if (needs.includes('贴牌定制')) lines.push(pick('Please share the logo or packaging requirements for a feasibility and cost review.', 'Für die Prüfung von Machbarkeit und Kosten benötigen wir Ihre Logo- oder Verpackungsvorgaben.', '请说明标识或包装要求，方便业务员核实定制方案和费用。'));
  if (needs.includes('样品')) lines.push(pick('How many samples do you need? Availability and freight need confirmation.', 'Wie viele Muster benötigen Sie? Verfügbarkeit und Versandkosten müssen geprüft werden.', '需要几件样品？库存和寄样费用需业务员确认。'));
  if (needs.includes('报价')) lines.push(pick('A firm quote depends on quantity, customization and shipping terms. Our sales team must confirm the price.', 'Der Preis hängt von Menge, Anpassungen und Lieferbedingungen ab. Ein verbindliches Angebot erfordert eine Prüfung durch den Vertrieb.', '报价取决于数量、定制要求和贸易条款，最终价格由业务员确认。'));
  if (needs.includes('交期与物流')) lines.push(pick(`Allow roughly ${leadDays} days for production, excluding transit. The schedule needs confirmation.`, `Die Fertigung dauert voraussichtlich ${leadDays} Tage, zuzüglich Transport. Der Termin ist noch zu bestätigen.`, `参考生产周期约 ${leadDays} 天，不含运输时间。排产和到货日期需另行确认。`));
  if (needs.includes('认证核实')) lines.push(pick('Which market and standard apply? The documents must be checked for this specific model.', 'Für welchen Markt und welche Norm? Die Unterlagen müssen für dieses Modell geprüft werden.', '请告知目标市场及认证要求，需要按具体型号核对证书。'));
  if (destination) lines.push(pick(`Destination: ${destination}.`, `Lieferziel: ${destination}.`, `目的地为${destination}。`));
  if (quantity && !destination) lines.push(pick('Which port or city should we quote for?', 'Für welchen Hafen oder Ort benötigen Sie das Angebot?', '请问目的港或收货城市是哪里？'));
  if (!needs.length && !quantity) lines.push(pick('What quantity are you considering?', 'Welche Stückzahl planen Sie?', '您预计采购多少件？'));
  return lines.join(language === 'zh' ? '' : ' ');
}

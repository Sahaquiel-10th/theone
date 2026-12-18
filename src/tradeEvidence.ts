// Public catalogue snapshots. Listings do not establish purchase intent or stock.
// Contact links, when available, describe marketplace / partner programmes.
export type MarketId = 'uk' | 'de';
export type ProductId = 'heater' | 'air' | 'kettle';
export type Candidate = {
  name: string;
  channel: string;
  catalog: Record<ProductId, { url: string; fact: string }>;
  contact?: string;
};

export const evidenceDate = '2026-12-18';
export const candidates: Record<MarketId, Candidate[]> = {
  uk: [
    {
      name: 'Argos',
      channel: '综合零售',
      catalog: {
        heater: {
          url: 'https://www.argos.co.uk/product/6310914',
          fact: 'Bush 2 kW 数显油汀配有遥控器和 24 小时定时。'
        },
        air: {
          url: 'https://www.argos.co.uk/browse/appliances/fans-heaters-and-dehumidifiers/air-purifiers/c%3A29443/',
          fact: '净化器专区同时展示 Shark 净化器和其他品牌的替换滤芯。'
        },
        kettle: {
          url: 'https://www.argos.co.uk/product/9497054',
          fact: 'Russell Hobbs 26080 玻璃壶容量 1.7 L，沸腾时亮蓝灯。'
        }
      }
    },
    {
      name: 'Currys',
      channel: '家电连锁',
      catalog: {
        heater: {
          url: 'https://www.currys.co.uk/appliances/fans-heating-and-air-treatment/heating-and-cooling/delonghi/oil-filled-radiators',
          fact: '德龙油汀专区同时陈列 Radia S 和 Dragon 4 系列。'
        },
        air: {
          url: 'https://www.currys.co.uk/appliances/fans-heating-and-air-treatment/air-purifiers/philips',
          fact: '飞利浦 AC3220 可用手机操控，配 HEPA 和活性炭滤网。'
        },
        kettle: {
          url: 'https://www.currys.co.uk/products/russell-hobbs-classics-jug-kettle-stainless-steel-10164829.html',
          fact: 'Classics 不锈钢水壶容量 1.7 L，带水垢过滤网。'
        }
      }
    },
    {
      name: 'B&Q',
      channel: '家居卖场',
      catalog: {
        heater: {
          url: 'https://www.diy.com/departments/goodhome-2000w-white-oil-filled-radiator/5059340980515_BQ.prd',
          fact: 'GoodHome 2000 W 三档油汀由卖场自营发货。'
        },
        air: {
          url: 'https://www.diy.com/departments/philips-air-purifier-600-series-quiet-and-energy-efficient-for-allergy-sufferers-hepa-filter-removes-99-97-of-pollutants/8720389025235_BQ.prd',
          fact: '飞利浦 600 系列净化器由第三方卖家在线销售。'
        },
        kettle: {
          url: 'https://www.diy.com/kitchen/kitchen-appliances/kettles.cat?Brand=Russell+Hobbs&Range=Kettle',
          fact: '水壶专区列出 1.7 L 不锈钢静音款 Buckingham。'
        }
      }
    }
  ],
  de: [
    {
      name: 'MediaMarkt',
      channel: '家电连锁',
      contact: 'https://www.mediamarkt.de/de/about-us/marketplace-contact/marketplace-contact',
      catalog: {
        heater: {
          url: 'https://www.mediamarkt.de/de/category/%C3%B6lradiatoren-880.html',
          fact: '德龙 TRRS0715 油汀列出三档功率，最高 1500 W。'
        },
        air: {
          url: 'https://www.mediamarkt.de/de/product/_philips-ac092010-pureprotect-mini-900-series-luftreiniger-arktisweiss-21-watt-raumgrosse-65-m-hepa-filter-vorfilter-2948714.html',
          fact: '飞利浦 AC0920 标注适用 65 ㎡，配有双层过滤系统。'
        },
        kettle: {
          url: 'https://www.mediamarkt.de/de/brand/bosch/haushaltskleingeraete/kuechenkleingeraete/wasserkocher',
          fact: '博世水壶专区同时展示黑、白和深红色的不同款型。'
        }
      }
    },
    {
      name: 'OTTO',
      channel: '综合电商',
      contact: 'https://www.otto.de/unternehmen/ueber-uns/otto-market-erklaert/',
      catalog: {
        heater: {
          url: 'https://www.otto.de/p/de-longhi-pinguino-elektro-heizkoerper-trns-0808-m-0105081104-radiator-weiss-S0CJL0LE/',
          fact: '德龙 TRNS 0808.M 采用五片散热设计，配旋钮温控。'
        },
        air: {
          url: 'https://www.otto.de/p/philips-luftreiniger-pureprotect-mini-900-series-luftreinigungsrate-250-m3-h-fuer-65-m2-raeume-2-schichten-hepa-filtersystem-leise-ac0920-10-2093949891/?variationId=1908091136',
          fact: '飞利浦 Mini 900 的标称空气净化量为 250 m³/h。'
        },
        kettle: {
          url: 'https://www.otto.de/p/wasserkocher-mymoment-twk3m124-1-7-l-2400-w-abschaltautomatik-tassenanzeige-beidseitige-wasserstandsanzeige-C1779415747/',
          fact: '博世 MyMoment 1.7 L 水壶带双侧水位窗和可拆滤网。'
        }
      }
    },
    {
      name: 'OBI',
      channel: '家居卖场',
      contact: 'https://partner.obi.de/',
      catalog: {
        heater: {
          url: 'https://www.obi.de/p/6339220/oelradiator-karup-1-500-w',
          fact: 'Karup 1500 W 油汀配有滚轮和可调温控器。'
        },
        air: {
          url: 'https://www.obi.de/p/3432598/luftreiniger-lr-55-262',
          fact: 'LR-55-262 净化器配三层滤网，支持定时和睡眠模式。'
        },
        kettle: {
          url: 'https://www.obi.de/p/2191175492450/severin-wasserkocher-wk-4322-schwarz-1-7-l-kunststoff',
          fact: 'Severin WK 4322 水壶标注 1.7 L 容量和外置水位窗。'
        }
      }
    }
  ]
};

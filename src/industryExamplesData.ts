export const examples=[
 {id:'park',name:'园区合作提案',audience:'给需要拍板的园区负责人',title:'午休的四十五分钟',detail:'把三个合作档位、单场成本和试办条件摆在一起。',input:'园区目标、场地条件、报价或合作边界',pitfall:'逐项核算，不把备选档位相加。估算与承诺分开。',source:'有往期方案时，可指定已连接的知识库查项目背景。仅有报价表也能开始。',task:'请为园区负责人制作一份可以直接打开的 HTML 合作提案。先说建议和理由，用适合决策者的版式对照合作档位、分项与合计、各方责任和试办验收。'},
 {id:'sales',name:'经营诊断',audience:'给要做下周排班和备货的店长',title:'多卖了，为什么少赚了？',detail:'从两周经营数据拆出客流、客单和毛利变动。',input:'同口径的两期销售、成本和订单明细',pitfall:'核对退款和统计周期，把能证明的变化与待验证的原因分开。',source:'直接上传两期报表即可。需要核对口径时，再指定已有资料中的定义。',task:'请用两期同口径材料做一份店长可以直接打开的 HTML 经营诊断。对照销售额、订单量、客单价和毛利，拆分变化来源，标明缺项和计算口径，给出下周能验证的行动和指标。'},
 {id:'field',name:'活动现场指南',audience:'给现场协调人和每个岗位',title:'下雨时，队伍怎么走？',detail:'把时间、入口、人手和雨天改线放进一张可打印的值班页。',input:'确认的场地图、时间表、分工与应急安排',pitfall:'不能凭空补入口、联系方式或安全承诺。场地变化先核实。',source:'可以直接给排班表和现场说明。多版材料请指明以哪一版为准。',task:'请为现场协调人制作可打印、适合手机阅读的 HTML 活动现场指南。按时间和岗位说明集合、动线、交接、异常处理和升级对象。用我确认的场地和预案，缺少关键信息先问我。'}
] as const;
export type Example=typeof examples[number];
export function exampleDraft(example:Example,existing:string){
 return [existing.trim(),example.task,example.pitfall,'只用这次提供或明确允许查阅的材料。先列出会影响结论的缺口，其他未知项标注待确认。交付前核对窄屏、打印和页内跳转。'].filter(Boolean).join('\n\n');
}

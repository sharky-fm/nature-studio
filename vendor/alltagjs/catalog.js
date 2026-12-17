import { workshopSpecs } from './garden/plans.js'
import { standSpecs } from './market/display.js'
import { streetSpecs } from './street/plans.js'
import { marketSpecs } from './market/plans.js'

// Width across X, height along Y, depth along Z. Nominal envelopes in metres.
// Slots are stable. A new finish or detail tier never changes the contact pattern.
export const catalogue = {
  ...workshopSpecs,
  ...marketSpecs,
  ...standSpecs,
  ...streetSpecs,
  wheelbarrow: {family:'garden',size:[.66,.68,1.65],state:{lift:0,distance:0,load:0},
    measures:{radius:.19,axle:[0,.19,.56],feet:[.224,0,-.331],grip:[.266,.55,-.754],capacity:75}},
  spade: {family:'garden',size:[.224,1.19,.084],tool:true,measures:{socket:.235,shaftRadius:.017}},
  rake: {family:'garden',size:[.466,1.54,.12],tool:true,measures:{socket:.108,shaftRadius:.015}},
  wateringCan: {family:'garden',size:[.70,.418,.252],state:{tilt:0,fill:.5},
    measures:{radius:.121,base:.014,lip:.286,capacity:10,outlet:[.445,.313,0],
      panels:[{id:'gauge',at:[.0377,.14663,.1165],width:.052,height:.221,arcRadius:.12245,yaw:.313,rig:'vessel'}]}},
  crate: {family:'garden',size:[.52,.278,.356],state:{bottles:0},
    measures:{stackPitch:.272,grid:[5,3],pitch:[.09,.094],gripWidth:.146,capacity:15,
      panels:[{id:'returns',at:[0,.143,.17835],width:.238,height:.051},
        {id:'returns.back',at:[0,.143,-.17835],width:.238,height:.051,yaw:Math.PI}]}},
  foldingChair: {family:'garden',size:[.506,.838,.566],state:{fold:0},
    measures:{halfRail:.306,openAngle:.81,closedAngle:.134,foot:.014,seatDepth:.421}}
}
export const kinds=Object.freeze(Object.keys(catalogue))
export const familyOf=kind=>Object.hasOwn(catalogue,kind)?catalogue[kind].family:undefined
export const isTool=kind=>Object.hasOwn(catalogue,kind)&&!!catalogue[kind].tool

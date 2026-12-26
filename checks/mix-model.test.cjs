const {test,before}=require('node:test')
const assert=require('node:assert/strict')
let validMix,equalMix,addPart,removePart,setPercent,mixProfile,pairSuggestions,shelfAlternatives,accordChanges
before(async()=>{
  ({validMix,equalMix,addPart,removePart,setPercent,mixProfile,pairSuggestions,shelfAlternatives,accordChanges}=await import('../atlas/mix-model.mjs'))
})

const ids=['a','b','c','d','e','f']
const flavors=ids.map(id=>({id}))
const mix=(...shares)=>shares.map((percent,i)=>({id:ids[i],percent}))

test('adding or removing a flavor preserves the ratio of the others and the total',()=>{
  const pair=mix(80,20)
  const trio=addPart(pair,'c')
  assert.deepEqual(trio,mix(54,13,33))
  assert.deepEqual(removePart(trio,'c'),mix(81,19))
  assert.deepEqual(setPercent(trio,'c',50),mix(40,10,50))
  assert.deepEqual(pair,mix(80,20))
})

test('only two to five distinct visible catalog ids with whole positive shares can be saved',()=>{
  for(const parts of [mix(1,99),mix(99,1),mix(1,1,1,1,96),mix(34,33,33)]){
    assert.equal(validMix(parts,flavors),true)
  }
  for(const parts of [null,{},'ab',[],mix(100),mix(95,1,1,1,1,1),mix(0,100),mix(-1,101),
    mix(50,49),mix(50,51),mix(1.5,98.5),mix('50',50),mix(NaN,50),mix(Infinity,50),
    [null,null],[, ...mix(50,50)],[mix(50)[0],mix(50)[0]],
    ...['',null,2,'A','unknown'].map(id=>[...mix(50),{id,percent:50}]),
    [...mix(50),{id:'b',percent:50,note:'private'}]]){
    assert.equal(validMix(parts,flavors),false)
  }
  for(const catalog of [null,{},[],[{id:'a'},{id:'b',visible:false}],[{id:'a'},{id:'b',hidden:true}]]){
    assert.equal(validMix(mix(50,50),catalog),false)
  }
})

test('empty and single drafts, stable equal splits and component limits',()=>{
  assert.deepEqual(equalMix([]),[])
  assert.deepEqual(addPart([],'a'),mix(100))
  assert.deepEqual(setPercent(mix(100),'a',40),mix(100))
  assert.deepEqual(removePart(mix(100),'a'),[])
  assert.deepEqual(removePart(mix(1,99),'b'),mix(100))
  assert.deepEqual(addPart(mix(100),'b'),mix(50,50))
  assert.deepEqual(equalMix(['a','a',null,'','b','c']),mix(34,33,33))
  assert.deepEqual(addPart(mix(50,50),'c'),mix(34,33,33))
  assert.deepEqual(equalMix(ids.slice(0,4)),mix(25,25,25,25))
  const full=mix(20,20,20,20,20)
  assert.deepEqual(equalMix(ids),full)
  assert.deepEqual(addPart(full,'f'),full)
  for(const id of ['a','b',' ',null,22]) assert.deepEqual(addPart(mix(30,70),id),mix(30,70))
  assert.deepEqual(removePart(mix(30,70),'f'),mix(30,70))
  assert.deepEqual(setPercent(mix(30,70),'f',80),mix(30,70))
})

test('editing clamps the target and reserves one point even for several tiny shares',()=>{
  const parts=Object.freeze(mix(1,1,1,37,60).map(Object.freeze))
  assert.deepEqual(setPercent(parts,'b',200),mix(1,96,1,1,1))
  assert.deepEqual(setPercent(parts,'e',80),mix(1,1,1,17,80))
  assert.deepEqual(setPercent(parts,'e',-2),mix(3,2,2,92,1))
  assert.deepEqual(setPercent(mix(90,10),'b',53.6),mix(46,54))
  for(const value of [NaN,Infinity,-Infinity,null,undefined,'']){
    assert.deepEqual(setPercent(parts,'d',value),parts)
  }
  assert.deepEqual(removePart(parts,'d'),[
    {id:'a',percent:2},{id:'b',percent:2},{id:'c',percent:1},{id:'e',percent:95}
  ])
})

test('seeded edits preserve order, bounds, the target, idempotence and the original input',()=>{
  let seed=762
  const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n)
  let parts=[]
  for(let i=0;i<5000;i++){
    const original=parts.map(part=>({...part}))
    const expected=parts.map(p=>p.id)
    const choice=random(5)
    let next
    if(!parts.length || choice===0 && parts.length<5){
      const available=ids.filter(id=>!expected.includes(id))
      const id=available[random(available.length)]
      expected.push(id)
      next=addPart(parts,id)
      assert.equal(next.at(-1).percent,Math.round(100/expected.length))
    }else if(choice===1){
      const [id]=expected.splice(random(parts.length),1)
      next=removePart(parts,id)
    }else{
      const index=random(parts.length), id=expected[index], value=random(131)-15
      next=setPercent(parts,id,value)
      const target=parts.length===1 ? 100 : Math.min(101-parts.length,Math.max(1,value))
      assert.equal(next[index].percent,target)
      assert.deepEqual(setPercent(next,id,value),next)
    }
    assert.deepEqual(parts,original)
    assert.deepEqual(next.map(p=>p.id),expected)
    if(next.length>1) assert.equal(validMix(next,flavors),true)
    else if(next.length) assert.equal(next[0].percent,100)
    parts=next
  }
})

const accord=(name,intensity,color='#445566')=>({name,intensity,color})
const pear={
  id:'a',accords:[accord('Сладкий',80),accord('Терпкий',40)],
  notes:{top:['Груша','Жёлтая слива','Лимон','Дыня','Мята'],heart:['Груша'],finish:['Дуб']}
}
const tea={
  id:'b',accords:[accord('Цветочный',90),accord(' сладкий ',40)],
  notes:{top:['Лайм','ГРУША'],heart:['желтая слива'],finish:['Мёд']}
}
const cocoa={id:'c',accords:[accord('Ореховый',91)],notes:{top:['Какао']}}
const blank={accords:[],notes:{top:[],heart:[],finish:[]},commonNotes:[],commonAccords:[]}

test('accords use actual percentages, stage notes use up to four labels and common notes span stages',()=>{
  const profile=mixProfile(mix(25,75),[tea,pear])
  assert.deepEqual(profile,{
    accords:[accord('Цветочный',68),accord('Сладкий',50),accord('Терпкий',10)],
    notes:{top:['Груша','Лайм','Жёлтая слива','Лимон'],heart:['желтая слива','Груша'],finish:['Мёд','Дуб']},
    commonNotes:['Груша','Жёлтая слива'],commonAccords:['Сладкий']
  })
  const three=mixProfile(mix(25,25,50),[pear,tea,cocoa])
  assert.deepEqual(three.commonNotes,profile.commonNotes)
  assert.deepEqual(three.commonAccords,profile.commonAccords)
  assert.deepEqual(three.accords[0],accord('Ореховый',46))
})

test('one flavor contributes each normalized label once, even if it recurs at multiple stages',()=>{
  const single={id:'a',accords:[accord('Мёд',23),accord('МЕД',97)],
    notes:{top:['Груша','груша',''],heart:['Груша']}}
  assert.deepEqual(mixProfile(mix(100),[single]),{
    ...blank,accords:[accord('Мёд',97)],notes:{top:['Груша'],heart:['Груша'],finish:[]}
  })
  assert.deepEqual(mixProfile(mix(50,50),[single,{id:'b'}]).commonNotes,[])
  assert.deepEqual(mixProfile(mix(50,50),[single]),blank)
  assert.deepEqual(mixProfile([],flavors),blank)
  assert.deepEqual(mixProfile(mix(50,50),flavors),blank)
})

test('even a one-percent contribution stays on the catalog scale and sorts by unrounded intensity',()=>{
  const trace={id:'a',accords:[accord('Терпкий',1),accord('Кислый',45)]}
  const main={id:'b',accords:[accord('Сладкий',80)]}
  assert.deepEqual(mixProfile(mix(1,99),[trace,main]).accords,[
    accord('Сладкий',79),accord('Кислый',1),accord('Терпкий',1)
  ])
})

test('common suggestions include notes beyond the preview, explain matches and follow the current split',()=>{
  const mint={id:'mint',notes:{heart:['мята']}}
  const honey={id:'honey',notes:{top:['МЕД']}}
  const both={id:'both',notes:{finish:['МЯТА','Мёд']}}
  const sweet={id:'sweet',accords:[accord('сладкий',90)]}
  const all=[pear,tea,cocoa,honey,mint,sweet,both,{...both,id:'hidden',visible:false}]
  const picks=pairSuggestions(mix(90,10),all)
  assert.deepEqual(picks.map(r=>r.flavor.id),['both','mint','sweet','honey'])
  assert.deepEqual(picks.map(r=>Object.keys(r).sort()),picks.map(()=>['flavor','reason']))
  assert.match(picks[1].reason,/нота.*мята/i)
  assert.match(picks[2].reason,/аккорд.*сладкий/i)
  assert.match(picks[3].reason,/нота.*мёд/i)
  assert.equal(pairSuggestions(mix(10,90),all,'common')[1].flavor,honey)
})

test('contrast uses the strongest new accord at 75 or above and resolves ties in catalog order',()=>{
  const boundary={id:'d',accords:[accord('СЛАДКИЙ',100),accord('Кислый',75)]}
  const other={id:'e',accords:[accord('Ягодный',75)]}
  const weak={id:'f',accords:[accord('Кофейный',74)]}
  const all=[pear,boundary,other,cocoa,weak,{...cocoa,id:'hidden',hidden:true}]
  assert.deepEqual(pairSuggestions(mix(100),all,'contrast'),[
    {flavor:cocoa,reason:'Новый аккорд «Ореховый»'},
    {flavor:boundary,reason:'Новый аккорд «Кислый»'},
    {flavor:other,reason:'Новый аккорд «Ягодный»'}
  ])
  for(const mode of ['contrast','common']){
    assert.deepEqual(pairSuggestions([],all,mode),[])
    assert.deepEqual(pairSuggestions(mix(100),[{id:'a'},cocoa],mode),[])
    assert.deepEqual(pairSuggestions(mix(50,50),all,mode),[])
  }
})

test('shelf replacements match only the selected ingredient and explain every visible alternative',()=>{
  const honey={id:'honey',notes:{heart:['мед']}}
  const floral={id:'floral',accords:[accord('цветочный',90)]}
  const mint={id:'mint',notes:{top:['Мята']}}
  const all=[pear,tea,cocoa,mint,honey,floral,{...tea,id:'hidden',hidden:true},{...tea,id:'off',visible:false},
    {...tea,id:'inherited'},{...tea,id:'absent'}]
  const entries={__proto__:{inherited:{}},a:{},b:{},hidden:{},off:{},mint:{want:true},honey:{favorite:true},
    floral:{tried:true,rating:1},c:{rating:5,body:'секрет',notes:['Мёд']}}
  const parts=Object.freeze(mix(99,1).map(Object.freeze))
  assert.deepEqual(shelfAlternatives(parts,1,all,entries),[
    {flavor:floral,reason:'Общий аккорд «Цветочный»'},
    {flavor:honey,reason:'Общая нота «Мёд»'},
    {flavor:cocoa,reason:'Нет общих нот и аккордов'},
    {flavor:mint,reason:'Нет общих нот и аккордов'}
  ])
  for(const index of [-1,0.5,2,'1']) assert.deepEqual(shelfAlternatives(parts,index,all,entries),[])
  for(const invalid of [null,mix(100),mix(50,49)]) assert.deepEqual(shelfAlternatives(invalid,0,all,entries),[])
  for(const empty of [null,{}, {a:{},b:{}}]) assert.deepEqual(shelfAlternatives(parts,1,all,empty),[])
})

test('all shelf matches keep their reasons even beyond the default limit and with ambiguous labels',()=>{
  const source={...cocoa,notes:{top:['Ореховый']}}
  const matches=ids.map(id=>({id:'other-'+id,accords:[accord('ОРЕХОВЫЙ',80)]}))
  const entries=Object.fromEntries(matches.map(f=>[f.id,{}]))
  assert.deepEqual(shelfAlternatives(equalMix(['a','c']),1,[pear,source,...matches],entries),
    matches.map(flavor=>({flavor,reason:'Общий аккорд «Ореховый»'})))
})

test('accord changes compare rounded profiles by normalized name and largest absolute change',()=>{
  const fruit={id:'d',accords:[accord(' СЛАДКИЙ ',60),accord('Терпкий',40),accord('Кислый',93)]}
  const all=[pear,tea,fruit]
  const original=Object.freeze(mix(25,75).map(Object.freeze))
  const changed=[{id:'d',percent:25},original[1]]
  assert.deepEqual(accordChanges(original,changed,all),[
    {name:'Кислый',before:0,after:23},
    {name:'Сладкий',before:50,after:45}
  ])
  assert.deepEqual(accordChanges(changed,original,all)[0],{name:'Кислый',before:23,after:0})
  assert.deepEqual(accordChanges(original,original,all),[])
  for(const invalid of [null,mix(100),mix(50,49),mix(25,50,25)]){
    assert.deepEqual(accordChanges(invalid,changed,all),[])
    assert.deepEqual(accordChanges(original,invalid,all),[])
  }
})

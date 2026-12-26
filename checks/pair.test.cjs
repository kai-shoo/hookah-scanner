const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const ScanCodes = require('../codes.js')

const first = '00036000291452'
const second = '10012345000017'
const matrix = {type:'Data Matrix',text:'01'+first+'21SECRET'}
const ean = {type:'EAN-13',text:first.slice(1)}
const other = {type:'GTIN-14',text:second}
const flatten = node => node.hidden ? [] : [node,...node.children.flatMap(flatten)]
const content = node => flatten(node).map(n=>n.textContent).join(' ')
const button = node => flatten(node).find(n=>n.type==='button')
const status = node => flatten(node).find(n=>n.role==='status')

function mount(codes=ScanCodes){
  function createElement(tag){
    return {
      tag,children:[],textContent:'',
      setAttribute(key,value){ this[key] = value },
      append(...nodes){ this.children.push(...nodes) },
      replaceChildren(...nodes){ this.children = nodes },
      click(){ if(!this.disabled) this.onclick() },
      focus(){}
    }
  }
  const window = {ScanCodes:codes}
  vm.runInNewContext(fs.readFileSync(require.resolve('../pair.js'),'utf8'),{window,document:{createElement}})
  const container = createElement('div'), actions = createElement('div'), changes = []
  const api = window.ScanPair.create({container,actions,onChange:id=>changes.push(id)})
  return {container,actions,changes,...api}
}

test('pin only the normalized GTIN and compare consecutive scans across formats',()=>{
  const {container,actions,changes,describe} = mount()
  assert.equal(container.hidden,true)
  describe(matrix)
  assert.equal(container.hidden,true)
  assert.equal(button(actions).textContent,'Сверить со следующим')
  button(actions).click()
  assert.deepEqual(changes,[first])
  assert.equal(container.hidden,false)
  assert.ok(content(container).includes(first))
  assert.doesNotMatch(content(container)+content(actions),/SECRET|совпадают/i)
  describe(ean)
  assert.equal(content(actions).split(first).length,3)
  assert.match(content(actions),/Сверяем номер товара, не подлинность/)
  assert.match(content(actions),/Номера совпадают/)
  const match = status(actions).className
  describe(other)
  assert.ok(content(actions).includes(first) && content(actions).includes(second))
  assert.match(content(actions),/Номера различаются/)
  assert.notEqual(status(actions).className,match)
  assert.deepEqual(changes,[first])
  button(actions).click()
  assert.deepEqual(changes,[first,second])
  assert.ok(content(container).includes(second))
  assert.ok(!content(actions).includes(first))
  describe(other)
  assert.match(content(actions),/Номера совпадают/)
  button(container).click()
  assert.equal(container.hidden,true)
  assert.ok(!content(actions).includes(second))
  assert.equal(button(actions).textContent,'Сверить со следующим')
})

test('invalid inputs never become references or reuse a previous result',()=>{
  const {container,actions,changes,describe,clear} = mount()
  const invalid = [{type:'QR',text:first},{type:'GTIN-14',text:'00000000000000'},
    {type:'EAN-13',text:'0036000291453'},null]
  clear()
  for(const record of invalid){
    describe(record)
    assert.equal(button(actions),undefined)
  }
  describe(ean)
  button(actions).click()
  for(const record of invalid){
    describe(other)
    describe(record)
    assert.equal(button(actions),undefined)
    assert.match(content(actions),/Невозможно сравнить/)
    assert.doesNotMatch(content(actions),/различаются|совпадают/)
    assert.ok(!content(actions).includes(second))
    assert.ok(content(container).includes(first))
  }
  describe(matrix)
  assert.match(content(actions),/Номера совпадают/)
  clear()
  clear()
  assert.deepEqual(changes,[first,null])
  assert.equal(container.hidden,true)
})

test('missing code module leaves comparison unavailable',()=>{
  const {actions,describe,changes} = mount(null)
  describe(other)
  assert.equal(button(actions),undefined)
  assert.deepEqual(changes,[])
  assert.match(content(actions),/недоступна/)
})

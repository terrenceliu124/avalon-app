const {request, approve, cancel} = require('../seatRecovery');

function setup() {
  const socket = {data:{}, connected:true, emit:jest.fn()};
  const player = {id:'old',name:'Ben',connected:false};
  const room = {code:'ABCD',host:'h',players:[player],phase:'quest'};
  const attach = jest.fn(()=>null);
  request(socket,room,player,attach);
  return {socket,room,player,attach,code:socket.data.seatCode};
}

beforeEach(()=>jest.useFakeTimers());
afterEach(()=>{
  jest.advanceTimersByTime(121000);
  jest.useRealTimers();
});

test('only the current host can restore the matching seat once',()=>{
  const {room,attach,code} = setup();
  expect(approve(room,'guest','Ben',code)).toBeTruthy();
  expect(approve(room,'h','Ben','000000')).toBeTruthy();
  expect(approve(room,'h','Cam',code)).toBeTruthy();
  expect(approve({...room},'h','Ben',code)).toBeTruthy();
  expect(attach).not.toHaveBeenCalled();
  expect(approve(room,'h','Ben',code)).toBeNull();
  expect(approve(room,'h','Ben',code)).toBeTruthy();
  expect(attach).toHaveBeenCalledTimes(1);
});

test.each(['expired','cancelled','new connection','occupied','removed','bot','game over','device offline'])('rejects %s requests',reason=>{
  const {socket,room,player,attach,code} = setup();
  if (reason==='expired') jest.advanceTimersByTime(120001);
  if (reason==='cancelled') cancel(socket);
  if (reason==='new connection') player.id = 'changed';
  if (reason==='occupied') player.connected = true;
  if (reason==='removed') room.players = [];
  if (reason==='bot') player.isBot = true;
  if (reason==='game over') room.phase = 'game_over';
  if (reason==='device offline') socket.connected = false;
  expect(approve(room,'h','Ben',code)).toBeTruthy();
  expect(attach).not.toHaveBeenCalled();
});

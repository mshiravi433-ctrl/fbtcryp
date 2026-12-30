/** Test-only RESP transport to an isolated local Redis; never production credentials. */
import net from 'node:net';
export function redisCommand(args, endpoint) {
  return new Promise((resolve) => {
    const socket = net.createConnection(endpoint); let data = Buffer.alloc(0), settled = false;
    const finish = (value) => { if (settled) return; settled = true; socket.destroy(); resolve(value); };
    socket.setTimeout(4000, () => finish({ ok: false })); socket.on('error', () => finish({ ok: false }));
    socket.on('connect', () => {
      socket.write(Buffer.concat([Buffer.from(`*${args.length}\r\n`), ...args.flatMap((arg) => {
        const bytes = Buffer.from(String(arg)); return [Buffer.from(`$${bytes.length}\r\n`), bytes, Buffer.from('\r\n')];
      })]));
    });
    socket.on('data', (chunk) => {
      data = Buffer.concat([data,chunk]); const end=data.indexOf('\r\n'); if(end<0)return;
      const type=String.fromCharCode(data[0]), body=data.subarray(1,end).toString();
      if(type==='-')return finish({ok:false,error:body});
      if(type==='+')return finish({ok:true,result:body});
      if(type===':')return finish({ok:true,result:Number(body)});
      if(type==='$') {const length=Number(body);if(length===-1)return finish({ok:true,result:null});
        if(data.length>=end+2+length+2)finish({ok:true,result:data.subarray(end+2,end+2+length).toString()});}
    });
  });
}

import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
const width=480,height=300, pixels=Buffer.alloc(width*height*3,255);
function pixel(x,y,r,g,b){if(x<0||y<0||x>=width||y>=height)return;const i=(y*width+x)*3;pixels[i]=r;pixels[i+1]=g;pixels[i+2]=b;}
for(let y=45;y<150;y++)for(let x=55;x<160;x++)pixel(x,y,225,35,40);
for(let y=30;y<165;y++)for(let x=295;x<430;x++)if((x-362)**2+(y-97)**2<58**2)pixel(x,y,35,90,220);
const digits={7:['11111','00001','00010','00100','01000','01000','01000'],4:['00010','00110','01010','10010','11111','00010','00010'],2:['01110','10001','00001','00010','00100','01000','11111'],9:['01110','10001','10001','01111','00001','00010','11100']};
for(const [index,n]of [...'7429'].entries())for(let y=0;y<7;y++)for(let x=0;x<5;x++)if(digits[n][y][x]==='1')for(let dy=0;dy<8;dy++)for(let dx=0;dx<8;dx++)pixel(140+index*52+x*8+dx,195+y*8+dy,20,20,20);
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
function chunk(type,data){const t=Buffer.from(type),length=Buffer.alloc(4),crc=Buffer.alloc(4);length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([t,data])));return Buffer.concat([length,t,data,crc]);}
const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
const scanlines=Buffer.alloc((width*3+1)*height);for(let y=0;y<height;y++)pixels.copy(scanlines,y*(width*3+1)+1,y*width*3,(y+1)*width*3);
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(scanlines)),chunk('IEND',Buffer.alloc(0))]);
const output=path.resolve(process.argv[2]||'data/vision-test.png');fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,png);console.log(`Test image: ${output}`);

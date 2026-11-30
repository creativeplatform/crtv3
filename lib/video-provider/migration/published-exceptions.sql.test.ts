import {PGlite} from '@electric-sql/pglite';
import {describe,expect,it} from 'vitest';
import {buildAssetCutoverPlan,renderAssetCutoverSql,type AccessVideoSnapshot} from './cutover-plan';
import type {PublishedPlaybackException} from './published-exceptions';
import type {ReadyAssetMapping} from './remap-plan';

const creator='0x'+'a'.repeat(40),hash='a'.repeat(64);
const id=(n:number)=>`${String(n).padStart(8,'0')}-1111-4111-8111-111111111111`;
const legacy=(n:number):AccessVideoSnapshot=>({id:n,asset_id:id(n),playback_id:`old-play-${n}`,status:'published',creator_id:creator,requires_metoken:false,metoken_price:0});
const mapping=(n:number):ReadyAssetMapping=>({livepeer_asset_id:id(n),livepeer_playback_id:`old-play-${n}`,frameworks_asset_id:`new-asset-${n}`,frameworks_playback_id:`new-play-${n}`,source_sha256:hash,source_bytes:123,state:'ready'});
const exception=(n:number,label:string):PublishedPlaybackException=>({videoId:n,legacyAssetId:id(n),legacyPlaybackId:`old-play-${n}`,label,reason:'import failed at the provider; recovery tracked separately'});

async function prepareCutover(db:PGlite):Promise<string>{
   await db.exec(`CREATE TABLE video_assets(id integer PRIMARY KEY,asset_id text,playback_id text,provider text,livepeer_asset_id text,livepeer_playback_id text,frameworks_asset_id text,frameworks_playback_id text,parent_playback_id text,creator_id text,status text,requires_metoken boolean,metoken_price numeric);
    CREATE TABLE metoken_transactions(id text PRIMARY KEY,playback_id text);
    CREATE TABLE frameworks_asset_imports(livepeer_asset_id uuid PRIMARY KEY,state text,frameworks_asset_id text,frameworks_playback_id text,source_sha256 text,source_bytes bigint);
    CREATE TABLE frameworks_vod_access(asset_id text PRIMARY KEY,playback_id text UNIQUE,creator_id text,status text,requires_metoken boolean,metoken_price numeric);
    INSERT INTO video_assets(id,asset_id,playback_id,creator_id,status,requires_metoken,metoken_price) VALUES(1,'${id(1)}','old-play-1','${creator}','published',false,0);
    INSERT INTO video_assets(id,asset_id,playback_id,creator_id,status,requires_metoken,metoken_price) VALUES(10,'${id(10)}','old-play-10','${creator}','published',false,0);
    INSERT INTO frameworks_asset_imports VALUES('${id(1)}','ready','new-asset-1','new-play-1','${hash}',123);`);
   const plan=buildAssetCutoverPlan({videos:[legacy(1),legacy(10)],references:[],mappings:[mapping(1)],archive:[{assetId:id(1),playbackId:'old-play-1',sha256:hash,sizeBytes:123}],publishedExceptions:[exception(10,'Monster')]});
   return renderAssetCutoverSql(plan,'apply');
}

describe('published exception SQL guard',()=>{
 it('allows an unchanged exception with a non-ready import',async()=>{
  const db=new PGlite();
  try{
   const sql=await prepareCutover(db);
   await db.exec(`INSERT INTO frameworks_asset_imports VALUES('${id(10)}','failed',NULL,NULL,'${hash}',123)`);
   await db.exec(sql);
   expect((await db.query("SELECT provider FROM video_assets WHERE id=1")).rows).toEqual([{provider:'frameworks'}]);
   expect((await db.query("SELECT asset_id FROM video_assets WHERE id=10")).rows).toEqual([{asset_id:id(10)}]);
  }finally{await db.close();}
 },30000);

 it.each([
  ['changes provider identity', "UPDATE video_assets SET asset_id='late-asset',playback_id='late-play',provider='frameworks' WHERE id=10"],
  ['gains a ready import while its video row stays unchanged', `INSERT INTO frameworks_asset_imports VALUES('${id(10)}','ready','late-asset','late-play','${hash}',123)`],
 ])('aborts the cutover when an excepted video %s after the snapshot',async(_scenario,change)=>{
  const db=new PGlite();
  try{
   const sql=await prepareCutover(db);
   await db.exec(change);
   await expect(db.exec(sql)).rejects.toMatchObject({code:'22012'});
   await db.exec('ROLLBACK');
   expect((await db.query("SELECT asset_id,provider FROM video_assets WHERE id=1")).rows).toEqual([{asset_id:id(1),provider:null}]);
   expect((await db.query("SELECT asset_id FROM frameworks_vod_access")).rows).toEqual([]);
  }finally{await db.close();}
 },30000);
});

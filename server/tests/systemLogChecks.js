import assert from 'node:assert/strict';
export async function checkSystemLogs({t,pool,request}) {
  await t.test('System logs persist status transitions and cancellation decisions, filter all events before stable pagination',async()=>{
    const o=(await pool.query("INSERT INTO orders(customer_name,status,payment_method,payment_status,total_amount) VALUES('Audit fixture','Pending','COD','Unpaid',100) RETURNING id")).rows[0];
    const c=await pool.connect();
    try {
      await c.query('BEGIN');await c.query("SELECT set_config('delivery.actor','Admin #999',true)");
      for(const status of ['Preparing','Cancellation Requested','Preparing'])await c.query('UPDATE orders SET status=$2 WHERE id=$1',[o.id,status]);
      await c.query('COMMIT');
    }finally{c.release();}
    const url='/api/admin/logs?orderId=ORD-'+String(o.id).padStart(3,'0')+'&actor=Admin%20%23999&limit=2';
    let result=await request(url);assert.equal(result.status,200,JSON.stringify(result.body));
    assert.equal(result.body.total,3);assert.equal(result.body.logs.length,2);
    const next=await request(url+'&page=2');assert.equal(next.body.logs.length,1);
    assert.equal(new Set([...result.body.logs,...next.body.logs].map(e=>e.event_id)).size,3);
    assert.ok([...result.body.logs,...next.body.logs].some(e=>e.description.includes('Pending → Preparing')));
    assert.equal((await request(url+'&page=99')).body.total,3);
    assert.equal((await request('/api/admin/logs?fromDate=2026-02-30')).status,400);
    const review={stage:'Under Review',requestedAt:'2026-11-14T04:00:00Z',previousStatus:'Preparing'};
    await pool.query("UPDATE orders SET status='Cancellation Requested',cancel_reason='Changed mind',cancellation_review=$2 WHERE id=$1",[o.id,review]);
    const decision={...review,stage:'Rejected',history:[{action:'reject',note:'Already preparing',actor:'Admin #999',at:'2026-11-14T04:01:00Z'}]};
    await pool.query("UPDATE orders SET status='Preparing',cancellation_review=$2 WHERE id=$1",[o.id,decision]);
    await pool.query('UPDATE orders SET cancellation_review=$2 WHERE id=$1',[o.id,{...review,requestedAt:'2026-11-14T04:02:00Z'}]);
    result=await request('/api/admin/logs?type=cancellation&orderId='+o.id+'&fromDate=2026-11-14&toDate=2026-11-14');
    assert.equal(result.body.total,3);assert.ok(result.body.logs.some(e=>e.action==='reject'));
    const failure=await import('../src/utils/systemLogs.js');await failure.recordSystemFailure(pool,'payment',Number(o.id));
    result=await request('/api/admin/logs?type=system&orderId='+o.id);assert.equal(result.body.logs[0].status,'Failed');
    await pool.query(`INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,occurred_at)
      SELECT $1,'order','Archived test event','Archive fixture','Deep archive fixture','Recorded','2020-01-01'::timestamptz FROM generate_series(1,520)`,[o.id]);
    result=await request('/api/admin/logs?search=Deep%20archive%20fixture&limit=50&page=11');
    assert.equal(result.body.total,520);assert.equal(result.body.logs.length,20);
    await pool.query(`INSERT INTO system_order_events(order_id,event_type,action,actor,description,status,occurred_at) VALUES
      ($1,'order','Boundary','Boundary fixture','Before Manila midnight','Recorded','2026-11-13T15:59:59Z'),
      ($1,'order','Boundary','Boundary fixture','At Manila midnight','Recorded','2026-11-13T16:00:00Z')`,[o.id]);
    result=await request('/api/admin/logs?actor=Boundary%20fixture&fromDate=2026-11-14&toDate=2026-11-14');
    assert.equal(result.body.total,1);assert.equal(result.body.logs[0].description,'At Manila midnight');
  });
}

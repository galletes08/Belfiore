import test from 'node:test';
import assert from 'node:assert/strict';
import {customerPasswordError,registrationErrors} from '../../shared/customerRegistration.js';
test('Customer password policy counts code points, refuses bcrypt truncation and preserves exact passphrases',()=>{
 assert.equal(customerPasswordError('  unique garden passphrase 7  '),'');
 assert.ok(customerPasswordError('password123456789'));
 assert.ok(customerPasswordError('x'.repeat(73)));
 assert.ok(customerPasswordError('\u{1F33F}'.repeat(19)));
 assert.equal(customerPasswordError('\u{1F33F}'.repeat(15)+' garden7'),'');
 const form={firstName:'Customer',lastName:'Test',email:'CUSTOMER@example.test',phone:'09171234567',password:'  unique garden passphrase 7  ',confirmPassword:'unique garden passphrase 7'};
 assert.ok(registrationErrors(form).confirmPassword);
 assert.deepEqual(registrationErrors({...form,confirmPassword:form.password}),{});
});

test('Signup validates contact numbers and basic safe passwords',()=>{
 assert.equal(customerPasswordError('garden42'),'');
 for(const password of ['short7','password123','abcdefgh','12345678'])assert.ok(customerPasswordError(password));
 const form={firstName:'Test',lastName:'User',email:'test@example.test',password:'garden42',confirmPassword:'garden42'};
 for(const phone of [undefined,'','abc','0917','12345678901'])assert.ok(registrationErrors({...form,phone}).phone);
 for(const phone of ['09171234567','+63 917 123 4567'])assert.deepEqual(registrationErrors({...form,phone}),{});
});
